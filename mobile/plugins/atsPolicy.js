/**
 * Expo's dev client turns on NSAllowsLocalNetworking so a debug build can
 * load Metro over http on the LAN. Store and preview builds embed the
 * JavaScript and must not keep that exception. EAS sets EAS_BUILD_PROFILE
 * while it prebuilds.
 */
function allowsLocalNetworking(profile) {
  return profile !== 'production' && profile !== 'preview';
}

module.exports = { allowsLocalNetworking };
