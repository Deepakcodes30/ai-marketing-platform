// What one action cost is charged for. Billing supports one answer: a request, whatever it makes (a carousel costs the same with few slides or many). In a content
// batch every post is its own request. Charging per picture is not built: it needs the gate to count and settle the pictures that were really made, and a decision
// on price, minimum and failed pictures. Until then no other unit may be published: it would be stored, shown and NOT charged. See "Action costs" in DEPLOY.md.
module.exports = { CHARGE_UNIT: 'per_request' };
