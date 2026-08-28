const express = require('express');
const authRoutes = require('./auth.routes');
const userRoutes = require('./user.routes');
const organizationRoutes = require('./organization.routes');
const brandProfileRoutes = require('./brandProfile.routes');
const websiteImportRoutes = require('./websiteImport.routes');
const productRoutes = require('./product.routes');
const businessBrainRoutes = require('./businessBrain.routes');
const competitorRoutes = require('./competitor.routes');
const personaRoutes = require('./persona.routes');
const customerLanguageRoutes = require('./customerLanguage.routes');
const marketingAuditRoutes = require('./marketingAudit.routes');
const marketingStrategyRoutes = require('./marketingStrategy.routes');
const marketingGoalRoutes = require('./marketingGoal.routes');
const contentPillarRoutes = require('./contentPillar.routes');
const contentStrategyRoutes = require('./contentStrategy.routes');

const router = express.Router();

router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/organizations', organizationRoutes);
router.use('/organizations', websiteImportRoutes);
router.use('/organizations', productRoutes);
router.use('/organizations', businessBrainRoutes);
router.use('/organizations', competitorRoutes);
router.use('/organizations', personaRoutes);
router.use('/organizations', customerLanguageRoutes);
router.use('/organizations', marketingAuditRoutes);
router.use('/organizations', marketingStrategyRoutes);
router.use('/organizations', marketingGoalRoutes);
router.use('/organizations', contentPillarRoutes);
router.use('/organizations', contentStrategyRoutes);
router.use('/brand-profile', brandProfileRoutes);

module.exports = router;
