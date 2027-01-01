// Which billing terms a plan is sold for, and what one costs.
const MONTHS = [1, 3, 6, 12];
const STANDARD = MONTHS.map((months) => ({ months, discountPercent: 0 }));

// plans.term_options is null for the standard terms with no discount.
const termsOf = (plan) => (Array.isArray(plan.termOptions) && plan.termOptions.length ? [...plan.termOptions].sort((a, b) => a.months - b.months) : STANDARD);
const subtotalPaise = (pricePaise, months, discountPercent = 0) => Math.round((pricePaise * months * (100 - discountPercent)) / 100);

module.exports = { MONTHS, STANDARD, termsOf, subtotalPaise };
