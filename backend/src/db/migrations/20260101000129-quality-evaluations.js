// Content Quality Judge: one row per judged piece, with the scores, the verdict and how many rounds of improvement it took.
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('quality_evaluations', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true, allowNull: false },
      organization_id: { type: Sequelize.INTEGER, allowNull: false },
      subject_type: { type: Sequelize.STRING(30), allowNull: false },
      subject_id: { type: Sequelize.INTEGER, allowNull: true },
      kind: { type: Sequelize.ENUM('content', 'creative'), allowNull: false },
      overall: { type: Sequelize.DECIMAL(3, 1), allowNull: false },
      verdict: { type: Sequelize.STRING(12), allowNull: false },
      rounds: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      metrics: { type: Sequelize.JSON, allowNull: false },
      history: { type: Sequelize.JSON, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
      updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('CURRENT_TIMESTAMP') },
    });
    await queryInterface.addIndex('quality_evaluations', ['organization_id', 'subject_type', 'subject_id'], { name: 'idx_quality_eval_subject' });
    await queryInterface.addIndex('quality_evaluations', ['organization_id', 'created_at'], { name: 'idx_quality_eval_org_created' });
  },
  async down(queryInterface) {
    await queryInterface.dropTable('quality_evaluations');
  },
};
