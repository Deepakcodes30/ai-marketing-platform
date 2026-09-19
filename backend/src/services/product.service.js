const path = require('path');
const { randomFilenameToken } = require('../utils/randomFilename.util');
const { Product, ProductVariant } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');
const { saveFile } = require('./storage');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MAX_IMAGES = 8;

const withVariants = { include: [{ model: ProductVariant, as: 'variants' }] };

const createProduct = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const { variants, ...productData } = data;
  const product = await Product.create({ ...productData, organizationId });

  if (variants?.length) {
    await ProductVariant.bulkCreate(
      variants.map((v) => ({ ...v, id: undefined, productId: product.id }))
    );
  }

  return Product.findByPk(product.id, withVariants);
};

const listProducts = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return Product.findAll({
    where: { organizationId },
    order: [['createdAt', 'DESC']],
    ...withVariants,
  });
};

const getProduct = async (organizationId, userId, productId) => {
  await assertMembership(organizationId, userId);
  const product = await Product.findOne({ where: { id: productId, organizationId }, ...withVariants });
  if (!product) throw new AppError('Product not found.', 404, 'NOT_FOUND');
  return product;
};

const updateProduct = async (organizationId, userId, productId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const product = await Product.findOne({ where: { id: productId, organizationId } });
  if (!product) throw new AppError('Product not found.', 404, 'NOT_FOUND');

  const { variants, ...productData } = data;
  await product.update(productData);

  if (variants) {
    // Simple replace-all strategy for variants: delete what's gone, update
    // what has an id, create what's new. Straightforward and correct for
    // the small variant lists this feature expects (max 30).
    const existing = await ProductVariant.findAll({ where: { productId } });
    const incomingIds = variants.filter((v) => v.id).map((v) => v.id);

    const toDelete = existing.filter((e) => !incomingIds.includes(e.id));
    if (toDelete.length) {
      await ProductVariant.destroy({ where: { id: toDelete.map((v) => v.id) } });
    }

    for (const variant of variants) {
      if (variant.id) {
        await ProductVariant.update(
          { name: variant.name, price: variant.price, inventory: variant.inventory, imageUrl: variant.imageUrl },
          { where: { id: variant.id, productId } }
        );
      } else {
        await ProductVariant.create({ ...variant, productId });
      }
    }
  }

  return Product.findByPk(product.id, withVariants);
};

const deleteProduct = async (organizationId, userId, productId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const product = await Product.findOne({ where: { id: productId, organizationId } });
  if (!product) throw new AppError('Product not found.', 404, 'NOT_FOUND');

  await product.destroy(); // cascades to variants at the DB level
};

const addProductImage = async (organizationId, userId, productId, file) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const product = await Product.findOne({ where: { id: productId, organizationId } });
  if (!product) throw new AppError('Product not found.', 404, 'NOT_FOUND');

  const existingImages = product.images || [];
  if (existingImages.length >= MAX_IMAGES) {
    throw new AppError(`A product can have at most ${MAX_IMAGES} images.`, 400, 'VALIDATION_ERROR');
  }

  const ext = path.extname(file.originalname) || '';
  const filename = `${productId}-${randomFilenameToken()}${ext}`;
  const { url } = await saveFile(file.buffer, { folder: 'products', filename });

  product.images = [...existingImages, url];
  await product.save();

  return product;
};

const removeProductImage = async (organizationId, userId, productId, imageUrl) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const product = await Product.findOne({ where: { id: productId, organizationId } });
  if (!product) throw new AppError('Product not found.', 404, 'NOT_FOUND');

  product.images = (product.images || []).filter((url) => url !== imageUrl);
  await product.save();

  return product;
};

module.exports = {
  createProduct,
  listProducts,
  getProduct,
  updateProduct,
  deleteProduct,
  addProductImage,
  removeProductImage,
};
