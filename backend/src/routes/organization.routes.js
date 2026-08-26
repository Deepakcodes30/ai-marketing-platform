const express = require('express');
const organizationController = require('../controllers/organization.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const {
  createOrganizationSchema,
  updateOrganizationSchema,
} = require('../validators/organization.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.post('/', validate(createOrganizationSchema), organizationController.create);
router.get('/', organizationController.list);
router.get('/options', organizationController.getOptions);
router.get('/:organizationId', organizationController.getOne);
router.patch('/:organizationId', validate(updateOrganizationSchema), organizationController.update);

module.exports = router;
