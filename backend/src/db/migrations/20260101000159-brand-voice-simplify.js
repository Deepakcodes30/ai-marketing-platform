'use strict';

// Brand voice, simplified: what a person has to answer is small (up to three tones, what never to say, and optionally a few posts that sound like them); the rest is drafted by the AI.
//  - tones: up to three picked from a short list.
//  - voice_samples: a few posts the person likes, used as the style evidence.
//  - status: 'draft' (written by the platform from the business information, waiting for a quick look) or 'approved'. Every voice that exists today was made by a person, so it is 'approved'.
//  - source: 'manual' | 'ai', who first wrote it.
//  - suggestion_log: which "your results suggest..." changes were applied or dismissed, so none is offered twice.
module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.addColumn('brand_voice_profiles', 'tones', { type: Sequelize.JSON, allowNull: true });
    await queryInterface.addColumn('brand_voice_profiles', 'voice_samples', { type: Sequelize.TEXT, allowNull: true });
    await queryInterface.addColumn('brand_voice_profiles', 'status', { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'approved' });
    await queryInterface.addColumn('brand_voice_profiles', 'source', { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'manual' });
    await queryInterface.addColumn('brand_voice_profiles', 'suggestion_log', { type: Sequelize.JSON, allowNull: true });
  },
  down: async (queryInterface) => {
    for (const c of ['suggestion_log', 'source', 'status', 'voice_samples', 'tones']) await queryInterface.removeColumn('brand_voice_profiles', c);
  },
};
