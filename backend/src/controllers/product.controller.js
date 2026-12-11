const catchAsync = require('../utils/catchAsync.util');
const { success, failure } = require('../utils/apiResponse.util');
const productService = require('../services/product.service');
const { previewProductsFromWebsite, previewProductFromText } = require('../services/productWebsiteImport.service');
const { assertMembership } = require('../services/organizationAccess.service');
const AppError = require('../errors/AppError');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];

const create = catchAsync(async (req, res) => {
  const product = await productService.createProduct(req.params.organizationId, req.user.id, req.body);
  return success(res, { product }, null, 201);
});

const list = catchAsync(async (req, res) => {
  const products = await productService.listProducts(req.params.organizationId, req.user.id);
  return success(res, { products });
});

const getOne = catchAsync(async (req, res) => {
  const product = await productService.getProduct(req.params.organizationId, req.user.id, req.params.productId);
  return success(res, { product });
});

const update = catchAsync(async (req, res) => {
  const product = await productService.updateProduct(
    req.params.organizationId,
    req.user.id,
    req.params.productId,
    req.body
  );
  return success(res, { product });
});

const remove = catchAsync(async (req, res) => {
  await productService.deleteProduct(req.params.organizationId, req.user.id, req.params.productId);
  return success(res, { message: 'Product deleted.' });
});

const uploadImage = catchAsync(async (req, res) => {
  if (!req.file) {
    return failure(res, 'No file uploaded.', 400, 'VALIDATION_ERROR');
  }
  const product = await productService.addProductImage(
    req.params.organizationId,
    req.user.id,
    req.params.productId,
    req.file
  );
  return success(res, { product });
});

const removeImage = catchAsync(async (req, res) => {
  const product = await productService.removeProductImage(
    req.params.organizationId,
    req.user.id,
    req.params.productId,
    req.body.url
  );
  return success(res, { product });
});

const previewImport = catchAsync(async (req, res) => {
  await assertMembership(req.params.organizationId, req.user.id, EDITOR_ROLES);

  let products;
  try {
    products = await previewProductsFromWebsite(req.params.organizationId, req.body.websiteUrl);
  } catch (err) {
    console.error('[productImport] preview failed:', err);
    throw new AppError(err.message || 'Could not import products from this website.', 400, 'IMPORT_ERROR');
  }

  return success(res, { products });
});

const previewImportText = catchAsync(async (req, res) => {
  await assertMembership(req.params.organizationId, req.user.id, EDITOR_ROLES);
  let products;
  try {
    products = await previewProductFromText(req.body.text);
  } catch (err) {
    console.error('[productImport] text preview failed:', err);
    throw new AppError(err.message || 'Could not read a product from that text.', 400, 'IMPORT_ERROR');
  }
  return success(res, { products });
});

const uploadVariantImage = catchAsync(async (req, res) => {
  if (!req.file) return failure(res, 'No file uploaded.', 400, 'VALIDATION_ERROR');
  const product = await productService.setVariantImage(req.params.organizationId, req.user.id, req.params.productId, req.params.variantId, req.file);
  return success(res, { product });
});

const removeVariantImage = catchAsync(async (req, res) => {
  const product = await productService.clearVariantImage(req.params.organizationId, req.user.id, req.params.productId, req.params.variantId);
  return success(res, { product });
});

const bulkCreate = catchAsync(async (req, res) => {
  const created = [];
  for (const productData of req.body.products) {
    const product = await productService.createImportedProduct(req.params.organizationId, req.user.id, {
      ...productData,
      source: 'website_import',
    });
    created.push(product);
  }
  return success(res, { products: created }, null, 201);
});

module.exports = { create, list, getOne, update, remove, uploadImage, removeImage, previewImport, previewImportText, bulkCreate, uploadVariantImage, removeVariantImage };
