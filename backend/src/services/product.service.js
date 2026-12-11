const path = require('path');
const { randomFilenameToken } = require('../utils/randomFilename.util');
const { Product, ProductVariant } = require('../models');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');
const { saveFile } = require('./storage');
const http = require('../utils/httpFetch.util');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const MAX_IMAGES = 8;

const VARIANT_ORDER = [{ model: ProductVariant, as: 'variants' }, 'id', 'ASC']; // a fixed order, so the form and the saved variants always line up
const withVariants = { include: [{ model: ProductVariant, as: 'variants' }], order: [VARIANT_ORDER] };

const createProduct = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const { variants, ...productData } = data;
  const product = await Product.create({ ...productData, organizationId });

  if (variants?.length) {
    await ProductVariant.bulkCreate(
      variants.map((v) => ({ ...v, imageUrl: v.imageUrl || null, id: undefined, productId: product.id }))
    );
  }

  return Product.findByPk(product.id, withVariants);
};

const listProducts = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return Product.findAll({
    where: { organizationId },
    ...withVariants,
    order: [['createdAt', 'DESC'], VARIANT_ORDER],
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
          { name: variant.name, price: variant.price, inventory: variant.inventory, imageUrl: variant.imageUrl || null },
          { where: { id: variant.id, productId } }
        );
      } else {
        await ProductVariant.create({ ...variant, imageUrl: variant.imageUrl || null, productId });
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

// One picture for ONE variant (its own colour, size ...). Stored like a product picture; the variant keeps the address.
const setVariantImage = async (organizationId, userId, productId, variantId, file) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const product = await Product.findOne({ where: { id: productId, organizationId } });
  if (!product) throw new AppError('Product not found.', 404, 'NOT_FOUND');
  const variant = await ProductVariant.findOne({ where: { id: variantId, productId } });
  if (!variant) throw new AppError('Variant not found.', 404, 'NOT_FOUND');

  const ext = path.extname(file.originalname) || '';
  const { url } = await saveFile(file.buffer, { folder: 'products', filename: `${productId}-v${variantId}-${randomFilenameToken()}${ext}` });
  await variant.update({ imageUrl: url });
  return Product.findByPk(productId, withVariants);
};

const clearVariantImage = async (organizationId, userId, productId, variantId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const product = await Product.findOne({ where: { id: productId, organizationId } });
  if (!product) throw new AppError('Product not found.', 404, 'NOT_FOUND');
  const variant = await ProductVariant.findOne({ where: { id: variantId, productId } });
  if (!variant) throw new AppError('Variant not found.', 404, 'NOT_FOUND');
  await variant.update({ imageUrl: null });
  return Product.findByPk(productId, withVariants);
};

// ---- pictures that come with an import ----
// An imported product points at pictures on the other shop's server. Those are copied into our own storage (the shop may block or remove them later, and our
// posts need a picture we can always serve). Anything that is not a real picture, is too big or cannot be fetched is skipped, never fails the import.
const IMAGE_TYPES = [
  { ext: '.jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: '.png', test: (b) => b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG' },
  { ext: '.gif', test: (b) => b.toString('latin1', 0, 3) === 'GIF' },
  { ext: '.webp', test: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
];
const rehostImage = async (url, name) => {
  if (!url) return null;
  try {
    const buf = await http.fetchPublicImage(url);
    const type = buf && IMAGE_TYPES.find((t) => t.test(buf));
    if (!type) return null;
    const { url: saved } = await saveFile(buf, { folder: 'products', filename: `${name}-${randomFilenameToken()}${type.ext}` });
    return saved;
  } catch (err) {
    console.error('[productImport] could not copy a product picture:', err.message);
    return null;
  }
};

// createProduct for an import: pictures (product + each variant's) are copied first, then the product is saved with our own addresses.
const createImportedProduct = async (organizationId, userId, data) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const { images = [], variants, ...rest } = data;
  // every distinct picture is copied once, a few at a time (a slow shop must not make the whole save wait for them one after another)
  const wanted = [...new Set([...images.slice(0, MAX_IMAGES), ...(variants || []).map((v) => v.imageUrl)].filter(Boolean))];
  const copies = new Map();
  for (let i = 0; i < wanted.length; i += 4) {
    const chunk = wanted.slice(i, i + 4);
    const done = await Promise.all(chunk.map((u) => rehostImage(u, 'import')));
    chunk.forEach((u, j) => copies.set(u, done[j]));
  }
  const stored = [];
  for (const u of images.slice(0, MAX_IMAGES)) { const s = copies.get(u); if (s && !stored.includes(s)) stored.push(s); }
  const outVariants = (variants || []).map((v) => ({ ...v, imageUrl: (v.imageUrl && copies.get(v.imageUrl)) || null }));
  const product = await createProduct(organizationId, userId, { ...rest, variants: outVariants });
  if (stored.length) { product.images = stored; await product.save(); }
  return Product.findByPk(product.id, withVariants);
};

module.exports = {
  setVariantImage,
  clearVariantImage,
  createImportedProduct,
  createProduct,
  listProducts,
  getProduct,
  updateProduct,
  deleteProduct,
  addProductImage,
  removeProductImage,
};
