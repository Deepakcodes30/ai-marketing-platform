'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    // 1. Add the rules columns to brand_voice_profiles - this is where all
    //    "how we sound and what we say" now lives, consolidated from what
    //    used to be split across brand_profiles too.
    await queryInterface.addColumn('brand_voice_profiles', 'always_rules', {
      type: Sequelize.JSON,
      allowNull: true,
    });
    await queryInterface.addColumn('brand_voice_profiles', 'never_rules', {
      type: Sequelize.JSON,
      allowNull: true,
    });

    // 2. Migrate any existing data forward rather than silently dropping it.
    const [profiles] = await queryInterface.sequelize.query(
      'SELECT organization_id, tone_of_voice, tone_notes, always_rules, never_rules FROM brand_profiles ' +
        'WHERE tone_of_voice IS NOT NULL OR tone_notes IS NOT NULL OR always_rules IS NOT NULL OR never_rules IS NOT NULL'
    );

    for (const p of profiles) {
      const toneDescriptors = p.tone_of_voice; // already a real array - mysql2 auto-parses JSON columns
      const toneText = [
        toneDescriptors?.length ? `Tone descriptors: ${toneDescriptors.join(', ')}` : null,
        p.tone_notes || null,
      ]
        .filter(Boolean)
        .join('. ');

      const [existingVoice] = await queryInterface.sequelize.query(
        'SELECT id, emotional_tone FROM brand_voice_profiles WHERE organization_id = :oid',
        { replacements: { oid: p.organization_id } }
      );

      if (existingVoice.length > 0) {
        // A brand voice row already exists (e.g. from Step 17) - merge in
        // the rules, and only fill emotional_tone if it wasn't already set
        // manually, so we don't clobber real work with migrated data.
        await queryInterface.sequelize.query(
          'UPDATE brand_voice_profiles SET always_rules = :ar, never_rules = :nr, ' +
            'emotional_tone = COALESCE(emotional_tone, :tone) WHERE organization_id = :oid',
          {
            replacements: {
              ar: p.always_rules ? JSON.stringify(p.always_rules) : null,
              nr: p.never_rules ? JSON.stringify(p.never_rules) : null,
              tone: toneText || null,
              oid: p.organization_id,
            },
          }
        );
      } else if (toneText || p.always_rules || p.never_rules) {
        await queryInterface.sequelize.query(
          'INSERT INTO brand_voice_profiles (organization_id, emotional_tone, always_rules, never_rules, created_at, updated_at) ' +
            'VALUES (:oid, :tone, :ar, :nr, NOW(), NOW())',
          {
            replacements: {
              oid: p.organization_id,
              tone: toneText || null,
              ar: p.always_rules ? JSON.stringify(p.always_rules) : null,
              nr: p.never_rules ? JSON.stringify(p.never_rules) : null,
            },
          }
        );
      }
    }

    // 3. Now that the data lives in brand_voice_profiles, remove the
    //    duplicate columns from brand_profiles.
    await queryInterface.removeColumn('brand_profiles', 'tone_of_voice');
    await queryInterface.removeColumn('brand_profiles', 'tone_notes');
    await queryInterface.removeColumn('brand_profiles', 'always_rules');
    await queryInterface.removeColumn('brand_profiles', 'never_rules');
  },

  down: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('brand_profiles', 'tone_of_voice', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('brand_profiles', 'tone_notes', { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.addColumn('brand_profiles', 'always_rules', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('brand_profiles', 'never_rules', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.removeColumn('brand_voice_profiles', 'always_rules');
    await queryInterface.removeColumn('brand_voice_profiles', 'never_rules');
  },
};
