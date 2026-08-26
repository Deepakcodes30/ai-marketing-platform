const express = require('express');
const brandProfileController = require('../controllers/brandProfile.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { uploadSingle } = require('../middlewares/upload.middleware');
const { brandProfileSchema } = require('../validators/brandProfile.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/options', brandProfileController.getOptions);
router.get('/:organizationId', brandProfileController.get);
router.put('/:organizationId', validate(brandProfileSchema), brandProfileController.upsert);
router.post('/:organizationId/logo', uploadSingle('logo'), brandProfileController.uploadLogo);

module.exports = router;
