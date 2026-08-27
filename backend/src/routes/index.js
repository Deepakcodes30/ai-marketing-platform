const express = require('express');
const authRoutes = require('./auth.routes');
const userRoutes = require('./user.routes');
const organizationRoutes = require('./organization.routes');
const brandProfileRoutes = require('./brandProfile.routes');
const websiteImportRoutes = require('./websiteImport.routes');
const productRoutes = require('./product.routes');

const router = express.Router();

router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/organizations', organizationRoutes);
router.use('/organizations', websiteImportRoutes);
router.use('/organizations', productRoutes);
router.use('/brand-profile', brandProfileRoutes);

module.exports = router;
