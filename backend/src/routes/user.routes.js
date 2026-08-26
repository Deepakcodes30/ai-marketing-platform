const express = require('express');
const userController = require('../controllers/user.controller');
const authenticate = require('../middlewares/authenticate.middleware');
const validate = require('../middlewares/validate.middleware');
const { updateProfileSchema, changePasswordSchema, setActiveOrganizationSchema } = require('../validators/user.validator');

const router = express.Router();

router.use(authenticate); // every route below this line is a protected route

router.get('/me', userController.getMe);
router.patch('/me', validate(updateProfileSchema), userController.updateMe);
router.patch('/me/password', validate(changePasswordSchema), userController.changePassword);
router.patch(
  '/me/active-organization',
  validate(setActiveOrganizationSchema),
  userController.setActiveOrganization
);

module.exports = router;
