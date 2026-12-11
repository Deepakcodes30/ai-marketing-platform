const express = require('express');
const productController = require('../controllers/product.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const creditGate = require('../middlewares/creditGate.middleware');
const requireFeature = require('../middlewares/requireFeature.middleware');
const validate = require('../middlewares/validate.middleware');
const { uploadSingle } = require('../middlewares/upload.middleware');
const { aiRateLimiter } = require('../middlewares/rateLimiter.middleware');
const {
  createProductSchema,
  updateProductSchema,
  importProductsSchema,
  importTextSchema,
  bulkCreateProductsSchema,
} = require('../validators/product.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/:organizationId/products', requireFeature('product_catalog'), productController.list);
router.post('/:organizationId/products', requireFeature('product_catalog'), validate(createProductSchema), productController.create);

// Import-from-website routes declared before /:productId so "import-from-website"
// isn't swallowed as a product ID — same ordering pattern used elsewhere.
router.post('/:organizationId/products/import-from-website', requireFeature('product_catalog'),
  aiRateLimiter,
  validate(importProductsSchema),
  creditGate('product_import'), productController.previewImport
);
router.post('/:organizationId/products/import-from-text', requireFeature('product_catalog'),
  aiRateLimiter,
  validate(importTextSchema),
  creditGate('product_import'), productController.previewImportText
);
router.post('/:organizationId/products/bulk-create', requireFeature('product_catalog'),
  validate(bulkCreateProductsSchema),
  productController.bulkCreate
);

router.get('/:organizationId/products/:productId', requireFeature('product_catalog'), productController.getOne);
router.patch('/:organizationId/products/:productId', requireFeature('product_catalog'), validate(updateProductSchema), productController.update);
router.delete('/:organizationId/products/:productId', requireFeature('product_catalog'), productController.remove);
router.post('/:organizationId/products/:productId/images', requireFeature('product_catalog'), uploadSingle('image'), productController.uploadImage);
router.post('/:organizationId/products/:productId/variants/:variantId/image', requireFeature('product_catalog'), uploadSingle('image'), productController.uploadVariantImage);
router.delete('/:organizationId/products/:productId/variants/:variantId/image', requireFeature('product_catalog'), productController.removeVariantImage);
router.delete('/:organizationId/products/:productId/images', requireFeature('product_catalog'), productController.removeImage);

module.exports = router;
