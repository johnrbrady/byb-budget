const { withInfoPlist } = require('expo/config-plugins');

const { allowsLocalNetworking } = require('./atsPolicy');

/**
 * Force App Transport Security closed. NSAllowsArbitraryLoads stays false,
 * there is no exception domain list, and the dev-client local-network
 * exception is removed for production and preview builds.
 */
function withNoCleartext(config) {
  return withInfoPlist(config, (mod) => {
    const existing = mod.modResults.NSAppTransportSecurity || {};
    const ats = { ...existing };
    ats.NSAllowsArbitraryLoads = false;
    ats.NSAllowsArbitraryLoadsInWebContent = false;
    ats.NSAllowsArbitraryLoadsForMedia = false;
    delete ats.NSExceptionDomains;
    if (!allowsLocalNetworking(process.env.EAS_BUILD_PROFILE)) {
      ats.NSAllowsLocalNetworking = false;
    }
    mod.modResults.NSAppTransportSecurity = ats;
    return mod;
  });
}

module.exports = withNoCleartext;
