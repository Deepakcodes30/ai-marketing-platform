// The business website is one setting: saving it in Business details or in Brand Setup refreshes the other screen, and both say so.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const read = (p) => fs.readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');

describe('one business website', () => {
  test('saving Brand Setup refreshes the business, and saving Business details refreshes Brand Setup', () => {
    assert.match(read('../src/store/api/brandProfileApi.js'), /updateBrandProfile[\s\S]*?invalidatesTags:[^\n]*'Organization'/);
    assert.match(read('../src/store/api/organizationApi.js'), /updateOrganization[\s\S]*?invalidatesTags:[^\n]*'BrandProfile'/);
  });
  test('both forms tell the person it is shared and what it is for', () => {
    assert.match(read('../src/components/settings/BusinessDetailsForm.js'), /id="website"[^\n]*hint="[^"]*Meta and on Google[^"]*Brand Setup/);
    assert.match(read('../src/components/settings/panels/BrandProfilePanel.js'), /hint="[^"]*Meta and on Google[^"]*Business details/);
  });
  test('a field hint shows under the box and gives way to an error', () => {
    const f = read('../src/components/common/TextField.js');
    assert.match(f, /hint && !error/); assert.match(f, /\{ label, id, error, hint, \.\.\.props \}/);
  });
  test('the ads screens never call a hook conditionally for the fallback website', () => {
    const p = read('../src/components/ads/panels/CampaignBuilderPanel.js');
    assert.match(p, /const googleBrandSite = useGetBrandProfileQuery/); assert.match(p, /const googleOrgSite = useGetOrganizationQuery/);
  });
});
