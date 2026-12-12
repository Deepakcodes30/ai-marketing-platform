'use strict';

// The business website was kept twice (Business details and Brand Setup), and Meta used one while Google used the other. It is now one setting kept in both places.
// This makes the existing rows agree: where both are filled and differ, Business details wins (it is the one Meta ads already used and the one shown at sign-up);
// where only one is filled, it is copied to the other.
module.exports = {
  up: async (queryInterface) => {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q("UPDATE organizations o JOIN brand_profiles b ON b.organization_id = o.id SET o.website = b.website WHERE (o.website IS NULL OR o.website = '') AND b.website IS NOT NULL AND b.website <> ''");
    await q("UPDATE brand_profiles b JOIN organizations o ON o.id = b.organization_id SET b.website = o.website WHERE o.website IS NOT NULL AND o.website <> '' AND (b.website IS NULL OR b.website <> o.website)");
  },
  // The earlier, different values are not kept anywhere, so there is nothing to put back.
  down: async () => {},
};
