const express = require('express');
const productController = require('../controllers/product.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { uploadSingle } = require('../middlewares/upload.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const {
  createProductSchema,
  updateProductSchema,
  importProductsSchema,
  bulkCreateProductsSchema,
} = require('../validators/product.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/products', productController.list);
router.post('/:organizationId/products', validate(createProductSchema), productController.create);

// Import-from-website routes declared before /:productId so "import-from-website"
// isn't swallowed as a product ID — same ordering pattern used elsewhere.
router.post(
  '/:organizationId/products/import-from-website',
  aiRateLimiter,
  validate(importProductsSchema),
  productController.previewImport
);
router.post(
  '/:organizationId/products/bulk-create',
  validate(bulkCreateProductsSchema),
  productController.bulkCreate
);

router.get('/:organizationId/products/:productId', productController.getOne);
router.patch('/:organizationId/products/:productId', validate(updateProductSchema), productController.update);
router.delete('/:organizationId/products/:productId', productController.remove);
router.post('/:organizationId/products/:productId/images', uploadSingle('image'), productController.uploadImage);
router.delete('/:organizationId/products/:productId/images', productController.removeImage);

module.exports = router;
