// Base URLs for explicitly configured legacy APIs. Leave blank to disable each API.
const legacyApiBaseUrls = {
  crop: "",
  market: "",
  weather: "",
};

window.FutureCropLegacy = {
  apiBaseUrl(moduleName) {
    try {
      const url = new URL(legacyApiBaseUrls[moduleName]);
      if (!["http:", "https:"].includes(url.protocol) ||
          url.username || url.password || url.search || url.hash) {
        return "";
      }
      return url.origin + url.pathname.replace(/\/+$/, "");
    } catch {
      return "";
    }
  },
};
