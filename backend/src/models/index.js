const { Sequelize, DataTypes } = require('sequelize');
const config = require('../config/database')[process.env.NODE_ENV || 'development'];

const sequelize = new Sequelize(config.database, config.username, config.password, config);

const db = {};

db.Sequelize = Sequelize;
db.sequelize = sequelize;

db.User = require('./user.model')(sequelize, DataTypes);
db.RefreshToken = require('./refreshToken.model')(sequelize, DataTypes);
db.Organization = require('./organization.model')(sequelize, DataTypes);
db.OrganizationMember = require('./organizationMember.model')(sequelize, DataTypes);
db.BrandProfile = require('./brandProfile.model')(sequelize, DataTypes);
db.WebsiteImport = require('./websiteImport.model')(sequelize, DataTypes);

// Associations
db.User.hasMany(db.RefreshToken, { foreignKey: 'userId', as: 'refreshTokens', onDelete: 'CASCADE' });
db.RefreshToken.belongsTo(db.User, { foreignKey: 'userId', as: 'user' });

// A user can belong to multiple organizations (businesses), and an
// organization can have multiple users — membership carries a role.
db.OrganizationMember.belongsTo(db.User, { foreignKey: 'userId', as: 'user' });
db.OrganizationMember.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });
db.User.hasMany(db.OrganizationMember, { foreignKey: 'userId', as: 'organizationMemberships' });
db.Organization.hasMany(db.OrganizationMember, { foreignKey: 'organizationId', as: 'memberships' });

// One brand profile per business, for now (see Step 4 decision).
db.Organization.hasOne(db.BrandProfile, { foreignKey: 'organizationId', as: 'brandProfile' });
db.BrandProfile.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

db.Organization.hasMany(db.WebsiteImport, { foreignKey: 'organizationId', as: 'websiteImports' });
db.WebsiteImport.belongsTo(db.Organization, { foreignKey: 'organizationId', as: 'organization' });

module.exports = db;
