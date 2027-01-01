const { Sequelize, DataTypes } = require('sequelize');
const config = require('../config/database')[process.env.NODE_ENV || 'development'];

const sequelize = new Sequelize(config.database, config.username, config.password, config);

const db = {};

db.Sequelize = Sequelize;
db.sequelize = sequelize;

db.User = require('./user.model')(sequelize, DataTypes);
db.RefreshToken = require('./refreshToken.model')(sequelize, DataTypes);
db.OAuthState = require('./oAuthState.model')(sequelize, DataTypes);
db.Organization = require('./organization.model')(sequelize, DataTypes);
db.OrganizationMember = require('./organizationMember.model')(sequelize, DataTypes);
db.OrganizationInvitation = require('./organizationInvitation.model')(sequelize, DataTypes);
db.BrandProfile = require('./brandProfile.model')(sequelize, DataTypes);
db.WebsiteImport = require('./websiteImport.model')(sequelize, DataTypes);
db.Product = require('./product.model')(sequelize, DataTypes);
db.ProductVariant = require('./productVariant.model')(sequelize, DataTypes);
db.BusinessBrainAnswer = require('./businessBrainAnswer.model')(sequelize, DataTypes);
db.Competitor = require('./competitor.model')(sequelize, DataTypes);
db.CompetitorReport = require('./competitorReport.model')(sequelize, DataTypes);
db.Persona = require('./persona.model')(sequelize, DataTypes);
db.ContentOpportunity = require('./contentOpportunity.model')(sequelize, DataTypes);
db.CreativeAssetProfile = require('./creativeAssetProfile.model')(sequelize, DataTypes);
db.CreativeBrief = require('./creativeBrief.model')(sequelize, DataTypes);
db.QualityEvaluation = require('./qualityEvaluation.model')(sequelize, DataTypes);
db.ExternalPost = require('./externalPost.model')(sequelize, DataTypes);
db.PostPerformance = require('./postPerformance.model')(sequelize, DataTypes);
db.CustomerLanguageEntry = require('./customerLanguageEntry.model')(sequelize, DataTypes);
db.CustomerLanguageReport = require('./customerLanguageReport.model')(sequelize, DataTypes);
db.MarketingAudit = require('./marketingAudit.model')(sequelize, DataTypes);
db.AiDebugCapture = require('./aiDebugCapture.model')(sequelize, DataTypes);
db.MarketingGoal = require('./marketingGoal.model')(sequelize, DataTypes);
db.MarketingGoalCheckin = require('./marketingGoalCheckin.model')(sequelize, DataTypes);
db.ContentPillar = require('./contentPillar.model')(sequelize, DataTypes);
db.ContentStrategy = require('./contentStrategy.model')(sequelize, DataTypes);
db.Strategy = require('./strategy.model')(sequelize, DataTypes);
db.CalendarEntry = require('./calendarEntry.model')(sequelize, DataTypes);
db.BrandVoiceProfile = require('./brandVoiceProfile.model')(sequelize, DataTypes);
db.Hook = require('./hook.model')(sequelize, DataTypes);
db.Caption = require('./caption.model')(sequelize, DataTypes);
db.ContentBatch = require('./contentBatch.model')(sequelize, DataTypes);
db.ContentBatchItem = require('./contentBatchItem.model')(sequelize, DataTypes);
db.Script = require('./script.model')(sequelize, DataTypes);
db.AdCopy = require('./adCopy.model')(sequelize, DataTypes);
db.Creative = require('./creative.model')(sequelize, DataTypes);
db.Carousel = require('./carousel.model')(sequelize, DataTypes);
db.MediaAssetVersion = require('./mediaAssetVersion.model')(sequelize, DataTypes);
db.MediaAssetApproval = require('./mediaAssetApproval.model')(sequelize, DataTypes);
Object.assign(db, require('./pricing.models')(sequelize, DataTypes));
Object.assign(db, require('./admin.models')(sequelize, DataTypes));
db.SocialAccount = require('./socialAccount.model')(sequelize, DataTypes);
db.SocialPost = require('./socialPost.model')(sequelize, DataTypes);
db.InboxItem = require('./inboxItem.model')(sequelize, DataTypes);
db.SocialAccountSnapshot = require('./socialAccountSnapshot.model')(sequelize, DataTypes);
db.Feature = require('./feature.model')(sequelize, DataTypes);
db.Plan = require('./plan.model')(sequelize, DataTypes);
db.PlanFeature = require('./planFeature.model')(sequelize, DataTypes);
db.MetaAdAccount = require('./metaAdAccount.model')(sequelize, DataTypes);
db.StoreConnection = require('./storeConnection.model')(sequelize, DataTypes);
db.StoreOrder = require('./storeOrder.model')(sequelize, DataTypes);
db.StorePrivacyRequest = require('./storePrivacyRequest.model')(sequelize, DataTypes);
db.MetaCampaign = require('./metaCampaign.model')(sequelize, DataTypes);
db.MetaAdSet = require('./metaAdSet.model')(sequelize, DataTypes);
db.MetaAdCreative = require('./metaAdCreative.model')(sequelize, DataTypes);
db.MetaAd = require('./metaAd.model')(sequelize, DataTypes);
db.MetaAudience = require('./metaAudience.model')(sequelize, DataTypes);
db.MetaCampaignInsight = require('./metaCampaignInsight.model')(sequelize, DataTypes);
db.ActionOutcome = require('./actionOutcome.model')(sequelize, DataTypes);
db.MetaCampaignDailyInsight = require('./metaCampaignDailyInsight.model')(sequelize, DataTypes);
db.CampaignPlan = require('./campaignPlan.model')(sequelize, DataTypes);
db.CampaignDraft = require('./campaignDraft.model')(sequelize, DataTypes);
db.CampaignDraftAdSet = require('./campaignDraftAdSet.model')(sequelize, DataTypes);
db.CampaignDraftAd = require('./campaignDraftAd.model')(sequelize, DataTypes);
db.MetaAdInsight = require('./metaAdInsight.model')(sequelize, DataTypes);
db.CreativeAnalysis = require('./creativeAnalysis.model')(sequelize, DataTypes);
db.CreativeDnaReport = require('./creativeDnaReport.model')(sequelize, DataTypes);
db.CampaignAnomaly = require('./campaignAnomaly.model')(sequelize, DataTypes);
db.OptimizationSetting = require('./optimizationSetting.model')(sequelize, DataTypes);
db.OptimizationAction = require('./optimizationAction.model')(sequelize, DataTypes);
db.WeeklyReport = require('./weeklyReport.model')(sequelize, DataTypes);
db.MarketingHealthScore = require('./marketingHealthScore.model')(sequelize, DataTypes);
db.UsageEvent = require('./usageEvent.model')(sequelize, DataTypes);
db.GoogleAdAccount = require('./googleAdAccount.model')(sequelize, DataTypes);
db.GoogleCampaign = require('./googleCampaign.model')(sequelize, DataTypes);
db.GoogleAdGroup = require('./googleAdGroup.model')(sequelize, DataTypes);
db.GoogleAd = require('./googleAd.model')(sequelize, DataTypes);
db.GoogleAdPerformance = require('./googleAdPerformance.model')(sequelize, DataTypes);
db.GoogleAssetPerformance = require('./googleAssetPerformance.model')(sequelize, DataTypes);
db.GoogleSearchTerm = require('./googleSearchTerm.model')(sequelize, DataTypes);
db.GoogleLandingPagePerformance = require('./googleLandingPagePerformance.model')(sequelize, DataTypes);
db.GoogleSearchTermProposal = require('./googleSearchTermProposal.model')(sequelize, DataTypes);
db.MarketingLearning = require('./marketingLearning.model')(sequelize, DataTypes);
db.LearningApplication = require('./learningApplication.model')(sequelize, DataTypes);
db.LearningProvenance = require('./learningProvenance.model')(sequelize, DataTypes);
db.AiUsageEvent = require('./aiUsageEvent.model')(sequelize, DataTypes);
db.BillingAccount = require('./billingAccount.model')(sequelize, DataTypes);
db.CreditLot = require('./creditLot.model')(sequelize, DataTypes);
db.CreditHold = require('./creditHold.model')(sequelize, DataTypes);
db.CreditTransaction = require('./creditTransaction.model')(sequelize, DataTypes);
db.CreditAction = require('./creditAction.model')(sequelize, DataTypes);
db.BillingProfile = require('./billingProfile.model')(sequelize, DataTypes);
db.BillingSubscription = require('./billingSubscription.model')(sequelize, DataTypes);
db.BillingPayment = require('./billingPayment.model')(sequelize, DataTypes);
db.BillingInvoice = require('./billingInvoice.model')(sequelize, DataTypes);
db.InvoiceCounter = require('./invoiceCounter.model')(sequelize, DataTypes);
db.BillingWebhookEvent = require('./billingWebhookEvent.model')(sequelize, DataTypes);
db.CreditPack = require('./creditPack.model')(sequelize, DataTypes);
db.BillingNotification = require('./billingNotification.model')(sequelize, DataTypes);
db.BillingCreditNote = require('./billingCreditNote.model')(sequelize, DataTypes);
db.CreditNoteCounter = require('./creditNoteCounter.model')(sequelize, DataTypes);
db.BusinessBrainVersion = require('./businessBrainVersion.model')(sequelize, DataTypes);
db.AiDecisionRecord = require('./aiDecisionRecord.model')(sequelize, DataTypes);
db.GoogleCampaignDailyInsight = require('./googleCampaignDailyInsight.model')(sequelize, DataTypes);
db.CmoPlan = require('./cmoPlan.model')(sequelize, DataTypes);
db.Experiment = require('./experiment.model')(sequelize, DataTypes);
db.ExperimentVariant = require('./experimentVariant.model')(sequelize, DataTypes);
db.ExperimentMeasurement = require('./experimentMeasurement.model')(sequelize, DataTypes);
db.CampaignOptimizationReview = require('./campaignOptimizationReview.model')(sequelize, DataTypes);
db.CampaignAssessment = require('./campaignAssessment.model')(sequelize, DataTypes);
db.GoogleAdInsight = require('./googleAdInsight.model')(sequelize, DataTypes);
db.GoogleAdAnalysis = require('./googleAdAnalysis.model')(sequelize, DataTypes);
db.GoogleAdDnaReport = require('./googleAdDnaReport.model')(sequelize, DataTypes);
db.GoogleCampaignPlan = require('./googleCampaignPlan.model')(sequelize, DataTypes);
db.GoogleCampaignDraft = require('./googleCampaignDraft.model')(sequelize, DataTypes);
db.GoogleCampaignDraftAdGroup = require('./googleCampaignDraftAdGroup.model')(sequelize, DataTypes);
db.GoogleCampaignDraftAd = require('./googleCampaignDraftAd.model')(sequelize, DataTypes);
db.GoogleCampaignDraftAssetGroup = require('./googleCampaignDraftAssetGroup.model')(sequelize, DataTypes);
db.GoogleAssetGroup = require('./googleAssetGroup.model')(sequelize, DataTypes);
db.Video = require('./video.model')(sequelize, DataTypes);
db.MarketingStrategy = require('./marketingStrategy.model')(sequelize, DataTypes);
db.IdempotencyKey = require('./idempotencyKey.model')(sequelize, DataTypes);

// Associations
db.User.hasMany(db.RefreshToken, { foreignKey: 'userId', as: 'refreshTokens', onDelete: 'CASCADE' });
db.RefreshToken.belongsTo(db.User, { foreignKey: 'userId', as: 'user' });

// A user can belong to multiple organizations (businesses), and an
// organization can have multiple users — membership carries a role.
db.OrganizationMember.belongsTo(db.User, { foreignKey: 'userId', as: 'user' });
db.OrganizationMember.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.OrganizationInvitation.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.OrganizationInvitation.belongsTo(db.User, { foreignKey: 'invitedBy', as: 'inviter' });
db.User.hasMany(db.OrganizationMember, { foreignKey: 'userId', as: 'organizationMemberships' });
db.Organization.hasMany(db.OrganizationMember, { foreignKey: 'organizationId', as: 'memberships' });

// One brand profile per business, for now (see Step 4 decision).
db.Organization.hasOne(db.BrandProfile, { foreignKey: 'organizationId', as: 'brandProfile' });
db.BrandProfile.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.WebsiteImport, { foreignKey: 'organizationId', as: 'websiteImports' });
db.WebsiteImport.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.Product, { foreignKey: 'organizationId', as: 'products' });
db.Product.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.Product.hasMany(db.ProductVariant, { foreignKey: 'productId', as: 'variants', onDelete: 'CASCADE' });
db.ProductVariant.belongsTo(db.Product, { foreignKey: 'productId', as: 'product' });

db.Organization.hasMany(db.BusinessBrainAnswer, { foreignKey: 'organizationId', as: 'businessBrainAnswers' });
db.BusinessBrainAnswer.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.Competitor, { foreignKey: 'organizationId', as: 'competitors' });
db.Competitor.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.Competitor.hasMany(db.CompetitorReport, { foreignKey: 'competitorId', as: 'reports', onDelete: 'CASCADE' });
db.CompetitorReport.belongsTo(db.Competitor, { foreignKey: 'competitorId', as: 'competitor' });

db.CreativeBrief.belongsTo(db.ContentOpportunity, { foreignKey: 'opportunityId', as: 'opportunity' });
db.Organization.hasMany(db.Persona, { foreignKey: 'organizationId', as: 'personas' });
db.Persona.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.CustomerLanguageEntry, { foreignKey: 'organizationId', as: 'customerLanguageEntries' });
db.CustomerLanguageEntry.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.Organization.hasMany(db.CustomerLanguageReport, { foreignKey: 'organizationId', as: 'customerLanguageReports' });
db.CustomerLanguageReport.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.MarketingAudit, { foreignKey: 'organizationId', as: 'marketingAudits' });
db.MarketingAudit.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.MarketingGoal, { foreignKey: 'organizationId', as: 'marketingGoals' });
db.MarketingGoal.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.MarketingGoal.hasMany(db.MarketingGoalCheckin, { foreignKey: 'goalId', as: 'checkins', onDelete: 'CASCADE' });
db.MarketingGoalCheckin.belongsTo(db.MarketingGoal, { foreignKey: 'goalId', as: 'goal' });

db.Organization.hasMany(db.ContentPillar, { foreignKey: 'organizationId', as: 'contentPillars' });
db.ContentPillar.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.Strategy, { foreignKey: 'organizationId', as: 'strategies' });
db.Strategy.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.Organization.hasMany(db.ContentStrategy, { foreignKey: 'organizationId', as: 'contentStrategies' });
db.ContentStrategy.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.CalendarEntry, { foreignKey: 'organizationId', as: 'calendarEntries' });
db.CalendarEntry.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasOne(db.BrandVoiceProfile, { foreignKey: 'organizationId', as: 'brandVoiceProfile' });
db.BrandVoiceProfile.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.Hook, { foreignKey: 'organizationId', as: 'hooks' });
db.Hook.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.Caption, { foreignKey: 'organizationId', as: 'captions' });
db.Caption.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.Caption.belongsTo(db.Hook, { foreignKey: 'hookId', as: 'hook' });

db.Organization.hasMany(db.Script, { foreignKey: 'organizationId', as: 'scripts' });
db.Script.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.Script.belongsTo(db.Hook, { foreignKey: 'hookId', as: 'linkedHook' });

db.Organization.hasMany(db.AdCopy, { foreignKey: 'organizationId', as: 'adCopies' });
db.AdCopy.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.AdCopy.belongsTo(db.Hook, { foreignKey: 'hookId', as: 'hook' });

db.Organization.hasMany(db.Creative, { foreignKey: 'organizationId', as: 'creatives' });
db.Creative.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.Creative.belongsTo(db.Product, { foreignKey: 'sourceProductId', as: 'sourceProduct' });

db.Organization.hasMany(db.Carousel, { foreignKey: 'organizationId', as: 'carousels' });
db.Carousel.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.SocialAccount, { foreignKey: 'organizationId', as: 'socialAccounts' });
db.SocialAccount.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.SocialPost, { foreignKey: 'organizationId', as: 'socialPosts' });
db.SocialPost.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.SocialPost.belongsTo(db.SocialAccount, { foreignKey: 'socialAccountId', as: 'socialAccount' });
db.SocialAccount.hasMany(db.SocialPost, { foreignKey: 'socialAccountId', as: 'posts' });
db.SocialPost.belongsTo(db.CalendarEntry, { foreignKey: 'calendarEntryId', as: 'calendarEntry' });
db.CalendarEntry.hasMany(db.SocialPost, { foreignKey: 'calendarEntryId', as: 'posts' });

db.Organization.hasMany(db.InboxItem, { foreignKey: 'organizationId', as: 'inboxItems' });
db.InboxItem.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.InboxItem.belongsTo(db.SocialAccount, { foreignKey: 'socialAccountId', as: 'socialAccount' });
db.SocialAccount.hasMany(db.InboxItem, { foreignKey: 'socialAccountId', as: 'inboxItems' });

db.SocialAccount.hasMany(db.SocialAccountSnapshot, { foreignKey: 'socialAccountId', as: 'snapshots' });
db.SocialAccountSnapshot.belongsTo(db.SocialAccount, { foreignKey: 'socialAccountId', as: 'socialAccount' });

db.Plan.belongsToMany(db.Feature, { through: db.PlanFeature, foreignKey: 'planId', otherKey: 'featureId', as: 'features' });
db.Feature.belongsToMany(db.Plan, { through: db.PlanFeature, foreignKey: 'featureId', otherKey: 'planId', as: 'plans' });
db.PlanFeature.belongsTo(db.Plan, { foreignKey: 'planId', as: 'plan' });
db.PlanFeature.belongsTo(db.Feature, { foreignKey: 'featureId', as: 'feature' });
db.Organization.belongsTo(db.Plan, { foreignKey: 'planId', as: 'plan' });
db.Plan.hasMany(db.Organization, { foreignKey: 'planId', as: 'organizations' });

db.Organization.hasMany(db.StoreConnection, { foreignKey: 'organizationId', as: 'storeConnections' });
db.StoreConnection.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.StoreConnection.hasMany(db.StoreOrder, { foreignKey: 'storeConnectionId', as: 'orders' });
db.StoreOrder.belongsTo(db.StoreConnection, { foreignKey: 'storeConnectionId', as: 'storeConnection' });
db.Organization.hasMany(db.MetaAdAccount, { foreignKey: 'organizationId', as: 'metaAdAccounts' });
db.MetaAdAccount.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.MetaAdAccount.hasMany(db.MetaCampaign, { foreignKey: 'adAccountId', as: 'campaigns' });
db.MetaCampaign.belongsTo(db.MetaAdAccount, { foreignKey: 'adAccountId', as: 'adAccount' });

db.MetaCampaign.hasMany(db.MetaAdSet, { foreignKey: 'campaignId', as: 'adSets' });
db.MetaAdSet.belongsTo(db.MetaCampaign, { foreignKey: 'campaignId', as: 'campaign' });

db.MetaAdSet.hasMany(db.MetaAd, { foreignKey: 'adSetId', as: 'ads' });
db.MetaAd.belongsTo(db.MetaAdSet, { foreignKey: 'adSetId', as: 'adSet' });

db.MetaAd.hasMany(db.MetaAdInsight, { foreignKey: 'adId', as: 'insights' });
db.MetaAdInsight.belongsTo(db.MetaAd, { foreignKey: 'adId', as: 'ad' });

db.CampaignDraftAd.hasOne(db.CreativeAnalysis, { foreignKey: 'campaignDraftAdId', as: 'analysis' });
db.CreativeAnalysis.belongsTo(db.CampaignDraftAd, { foreignKey: 'campaignDraftAdId', as: 'ad' });

db.Organization.hasMany(db.CreativeDnaReport, { foreignKey: 'organizationId', as: 'creativeDnaReports' });
db.CreativeDnaReport.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.ContentBatch, { foreignKey: 'organizationId', as: 'contentBatches' });
db.ContentBatch.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.ContentBatch.hasMany(db.ContentBatchItem, { foreignKey: 'batchId', as: 'items' });
db.ContentBatchItem.belongsTo(db.ContentBatch, { foreignKey: 'batchId', as: 'batch' });

db.ContentBatchItem.belongsTo(db.CalendarEntry, { foreignKey: 'calendarEntryId', as: 'calendarEntry' });
db.CalendarEntry.hasOne(db.ContentBatchItem, { foreignKey: 'calendarEntryId', as: 'batchItem' });
db.CalendarEntry.belongsTo(db.Creative, { foreignKey: 'creativeId', as: 'creative' });
db.CalendarEntry.belongsTo(db.Video, { foreignKey: 'videoId', as: 'video' });
db.ContentBatchItem.belongsTo(db.Hook, { foreignKey: 'hookId', as: 'hook' });
db.ContentBatchItem.belongsTo(db.Creative, { foreignKey: 'creativeId', as: 'creative' });
db.ContentBatchItem.belongsTo(db.Video, { foreignKey: 'videoId', as: 'video' });
db.ContentBatchItem.belongsTo(db.Video, { foreignKey: 'pendingVideoId', as: 'pendingVideo', constraints: false });
db.ContentBatchItem.belongsTo(db.Carousel, { foreignKey: 'carouselId', as: 'carousel' });
db.ContentBatchItem.hasMany(db.Caption, { foreignKey: 'contentBatchItemId', as: 'captions' });
db.Caption.belongsTo(db.ContentBatchItem, { foreignKey: 'contentBatchItemId', as: 'batchItem' });

db.MetaCampaign.hasMany(db.CampaignAnomaly, { foreignKey: 'campaignId', as: 'anomalies' });
db.CampaignAnomaly.belongsTo(db.MetaCampaign, { foreignKey: 'campaignId', as: 'campaign' });
db.CampaignAnomaly.belongsTo(db.MetaAd, { foreignKey: 'targetAdId', as: 'targetAd' });
db.CampaignAnomaly.belongsTo(db.GoogleCampaign, { foreignKey: 'googleCampaignId', as: 'googleCampaign' });
db.CampaignAnomaly.belongsTo(db.GoogleAd, { foreignKey: 'targetGoogleAdId', as: 'targetGoogleAd' });

db.Organization.hasMany(db.OptimizationSetting, { foreignKey: 'organizationId', as: 'optimizationSettings' });
db.OptimizationSetting.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.OptimizationAction, { foreignKey: 'organizationId', as: 'optimizationActions' });
db.OptimizationAction.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.OptimizationAction.belongsTo(db.CampaignAnomaly, { foreignKey: 'anomalyId', as: 'anomaly' });

db.Organization.hasMany(db.WeeklyReport, { foreignKey: 'organizationId', as: 'weeklyReports' });
db.WeeklyReport.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.MarketingHealthScore, { foreignKey: 'organizationId', as: 'healthScores' });
db.MarketingHealthScore.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.GoogleAdAccount, { foreignKey: 'organizationId', as: 'googleAdAccounts' });
db.GoogleAdAccount.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.GoogleAdAccount.hasMany(db.GoogleCampaign, { foreignKey: 'adAccountId', as: 'campaigns' });
db.GoogleCampaign.belongsTo(db.GoogleAdAccount, { foreignKey: 'adAccountId', as: 'adAccount' });

db.GoogleCampaign.hasMany(db.GoogleAdGroup, { foreignKey: 'campaignId', as: 'adGroups' });
db.GoogleCampaign.hasMany(db.GoogleAssetGroup, { foreignKey: 'campaignId', as: 'assetGroups' });
db.GoogleAssetGroup.belongsTo(db.GoogleCampaign, { foreignKey: 'campaignId', as: 'campaign' });
db.GoogleAdGroup.belongsTo(db.GoogleCampaign, { foreignKey: 'campaignId', as: 'campaign' });

db.GoogleAdGroup.hasMany(db.GoogleAd, { foreignKey: 'adGroupId', as: 'ads' });
db.GoogleAd.hasMany(db.GoogleAdPerformance, { foreignKey: 'googleAdRef', as: 'performance' });
db.GoogleAdPerformance.belongsTo(db.GoogleAd, { foreignKey: 'googleAdRef', as: 'ad' });
db.GoogleAd.hasMany(db.GoogleAssetPerformance, { foreignKey: 'googleAdRef', as: 'assets' });
db.GoogleAssetPerformance.belongsTo(db.GoogleAd, { foreignKey: 'googleAdRef', as: 'ad' });
db.GoogleAdGroup.hasMany(db.GoogleSearchTerm, { foreignKey: 'googleAdGroupRef', as: 'searchTerms' });
db.GoogleSearchTerm.belongsTo(db.GoogleAdGroup, { foreignKey: 'googleAdGroupRef', as: 'adGroup' });
db.GoogleSearchTerm.belongsTo(db.GoogleCampaign, { foreignKey: 'googleCampaignRef', as: 'campaign' });
db.GoogleLandingPagePerformance.belongsTo(db.GoogleAdGroup, { foreignKey: 'googleAdGroupRef', as: 'adGroup' });
db.GoogleSearchTermProposal.belongsTo(db.GoogleAdGroup, { foreignKey: 'googleAdGroupRef', as: 'adGroup' });
db.GoogleSearchTermProposal.belongsTo(db.GoogleCampaign, { foreignKey: 'googleCampaignRef', as: 'campaign' });
db.MarketingLearning.hasMany(db.LearningApplication, { foreignKey: 'learningId', as: 'applications' });
db.LearningApplication.belongsTo(db.MarketingLearning, { foreignKey: 'learningId', as: 'learning' });
db.GoogleAd.belongsTo(db.GoogleAdGroup, { foreignKey: 'adGroupId', as: 'adGroup' });

db.GoogleCampaign.hasMany(db.GoogleAdInsight, { foreignKey: 'campaignId', as: 'insights' });
db.GoogleAdInsight.belongsTo(db.GoogleCampaign, { foreignKey: 'campaignId', as: 'campaign' });

db.GoogleAd.hasOne(db.GoogleAdAnalysis, { foreignKey: 'googleAdId', as: 'analysis' });
db.GoogleAdAnalysis.belongsTo(db.GoogleAd, { foreignKey: 'googleAdId', as: 'ad' });

db.Organization.hasMany(db.GoogleAdDnaReport, { foreignKey: 'organizationId', as: 'googleAdDnaReports' });
db.GoogleAdDnaReport.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.GoogleCampaignPlan, { foreignKey: 'organizationId', as: 'googleCampaignPlans' });
db.GoogleCampaignPlan.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.GoogleCampaignPlan.belongsTo(db.GoogleAdAccount, { foreignKey: 'adAccountId', as: 'adAccount' });

db.Organization.hasMany(db.GoogleCampaignDraft, { foreignKey: 'organizationId', as: 'googleCampaignDrafts' });
db.GoogleCampaignDraft.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.GoogleCampaignDraft.belongsTo(db.GoogleAdAccount, { foreignKey: 'adAccountId', as: 'adAccount' });
db.GoogleCampaignDraft.belongsTo(db.GoogleCampaignPlan, { foreignKey: 'googleCampaignPlanId', as: 'plan' });

db.GoogleCampaignDraft.hasMany(db.GoogleCampaignDraftAdGroup, { foreignKey: 'campaignDraftId', as: 'adGroups' });
db.GoogleCampaignDraftAdGroup.belongsTo(db.GoogleCampaignDraft, { foreignKey: 'campaignDraftId', as: 'campaignDraft' });
db.GoogleCampaignDraft.hasMany(db.GoogleCampaignDraftAssetGroup, { foreignKey: 'campaignDraftId', as: 'assetGroups' });
db.GoogleCampaignDraftAssetGroup.belongsTo(db.GoogleCampaignDraft, { foreignKey: 'campaignDraftId', as: 'campaignDraft' });

db.GoogleCampaignDraftAdGroup.hasMany(db.GoogleCampaignDraftAd, { foreignKey: 'campaignDraftAdGroupId', as: 'ads' });
db.GoogleCampaignDraftAd.belongsTo(db.GoogleCampaignDraftAdGroup, { foreignKey: 'campaignDraftAdGroupId', as: 'adGroup' });

db.MetaAdAccount.hasMany(db.MetaAdCreative, { foreignKey: 'adAccountId', as: 'creatives' });
db.MetaAdCreative.belongsTo(db.MetaAdAccount, { foreignKey: 'adAccountId', as: 'adAccount' });
db.MetaAd.belongsTo(db.MetaAdCreative, { foreignKey: 'creativeId', as: 'creative' });

db.MetaAdAccount.hasMany(db.MetaAudience, { foreignKey: 'adAccountId', as: 'audiences' });
db.MetaAudience.belongsTo(db.MetaAdAccount, { foreignKey: 'adAccountId', as: 'adAccount' });

db.MetaCampaign.hasMany(db.MetaCampaignInsight, { foreignKey: 'campaignId', as: 'insights' });
db.MetaCampaignInsight.belongsTo(db.MetaCampaign, { foreignKey: 'campaignId', as: 'campaign' });
db.OptimizationAction.hasOne(db.ActionOutcome, { foreignKey: 'actionId', as: 'outcome' });
db.ActionOutcome.belongsTo(db.OptimizationAction, { foreignKey: 'actionId', as: 'action' });
db.MetaCampaign.hasMany(db.MetaCampaignDailyInsight, { foreignKey: 'campaignId', as: 'dailyInsights' });
db.MetaCampaignDailyInsight.belongsTo(db.MetaCampaign, { foreignKey: 'campaignId', as: 'campaign' });

db.Organization.hasMany(db.CampaignPlan, { foreignKey: 'organizationId', as: 'campaignPlans' });
db.CampaignPlan.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.CampaignPlan.belongsTo(db.MetaAdAccount, { foreignKey: 'adAccountId', as: 'adAccount' });

db.Organization.hasMany(db.CampaignDraft, { foreignKey: 'organizationId', as: 'campaignDrafts' });
db.CampaignDraft.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.Organization.hasMany(db.BusinessBrainVersion, { foreignKey: 'organizationId', as: 'businessBrainVersions' });
db.BusinessBrainVersion.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.Organization.hasMany(db.CampaignOptimizationReview, { foreignKey: 'organizationId', as: 'optimizationReviews' });
db.CampaignOptimizationReview.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.Organization.hasMany(db.AiDecisionRecord, { foreignKey: 'organizationId', as: 'aiDecisionRecords' });
db.AiDecisionRecord.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.Experiment.hasMany(db.ExperimentVariant, { foreignKey: 'experimentId', as: 'variants' });
db.ExperimentVariant.belongsTo(db.Experiment, { foreignKey: 'experimentId', as: 'experiment' });
db.ExperimentVariant.hasMany(db.ExperimentMeasurement, { foreignKey: 'variantId', as: 'measurements' });
db.Experiment.hasMany(db.ExperimentMeasurement, { foreignKey: 'experimentId', as: 'measurements' });
db.CampaignDraft.belongsTo(db.MetaAdAccount, { foreignKey: 'adAccountId', as: 'adAccount' });
db.CampaignDraft.belongsTo(db.SocialAccount, { foreignKey: 'pageId', as: 'page' });
db.CampaignDraft.belongsTo(db.CampaignPlan, { foreignKey: 'campaignPlanId', as: 'campaignPlan' });
db.CampaignDraft.hasMany(db.CampaignDraftAdSet, { foreignKey: 'campaignDraftId', as: 'adSets' });
db.CampaignDraftAdSet.belongsTo(db.CampaignDraft, { foreignKey: 'campaignDraftId', as: 'campaignDraft' });
db.CampaignDraftAdSet.hasMany(db.CampaignDraftAd, { foreignKey: 'campaignDraftAdSetId', as: 'ads' });
db.CampaignDraftAd.belongsTo(db.CampaignDraftAdSet, { foreignKey: 'campaignDraftAdSetId', as: 'adSet' });

db.Organization.hasMany(db.Video, { foreignKey: 'organizationId', as: 'videos' });
db.Video.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.Video.belongsTo(db.Script, { foreignKey: 'scriptId', as: 'script' });

db.Organization.hasMany(db.MarketingStrategy, { foreignKey: 'organizationId', as: 'marketingStrategies' });
db.MarketingStrategy.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

// Every generated asset keeps a CreativeAssetProfile (see services/creativeAssetProfile.service). The service is required lazily because it requires this file,
// and it never throws: refreshing a profile cannot fail the asset it describes.
const PROFILE_TYPES = { Creative: 'creative', Carousel: 'carousel', Video: 'video' };
const PROFILE_TRIGGERS = ['status', 'quality', 'qualityStatus', 'reviewed', 'plan', 'slides', 'scenes', 'imageUrl', 'opportunityId', 'productId', 'sourceProductId', 'creativeBriefId', 'scriptId', 'overlay', 'coverImageUrl', 'videoUrl'];
for (const [modelName, assetType] of Object.entries(PROFILE_TYPES)) {
  db[modelName].addHook('afterSave', 'creativeAssetProfile', async (instance) => {
    const changed = typeof instance.changed === 'function' ? instance.changed() : false;
    if (Array.isArray(changed) && !changed.some((k) => PROFILE_TRIGGERS.includes(k))) return;
    await require('../services/creativeAssetProfile.service').refresh(assetType, instance);
  });
  db[modelName].addHook('afterDestroy', 'creativeAssetProfile', async (instance) => {
    await require('../services/creativeAssetProfile.service').remove(assetType, instance);
  });
}

module.exports = db;
