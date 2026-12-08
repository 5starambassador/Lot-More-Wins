module.exports = function (api) {
  api.cache(true);
  // Screens are styled with StyleSheet only. babel-preset-expo adds the Reanimated (worklets) plugin itself.
  return { presets: ['babel-preset-expo'] };
};
