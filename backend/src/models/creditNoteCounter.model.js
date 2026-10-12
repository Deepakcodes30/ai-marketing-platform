module.exports = (sequelize, DataTypes) => sequelize.define(
  'CreditNoteCounter',
  {
    financialYear: { type: DataTypes.STRING(5), primaryKey: true, field: 'financial_year' },
    lastSeq: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'last_seq' },
  },
  { tableName: 'credit_note_counters', underscored: true, timestamps: false }
);
