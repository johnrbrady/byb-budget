import { allowsLocalNetworking } from '../plugins/atsPolicy';

test('production and preview builds drop the local-network cleartext exception', () => {
  expect(allowsLocalNetworking('production')).toBe(false);
  expect(allowsLocalNetworking('preview')).toBe(false);
  expect(allowsLocalNetworking('development')).toBe(true);
  expect(allowsLocalNetworking(undefined)).toBe(true);
});
