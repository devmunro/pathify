// Existing app.json remains the source of application IDs and Android schemes.
// Credential Manager uses the configured Web OAuth client ID directly on
// Android, so no Firebase files or fake custom Google redirect are required.
module.exports = ({ config }) => {
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  if (!iosClientId) return config;
  const suffix = ".apps.googleusercontent.com";
  if (!iosClientId.endsWith(suffix) || !/^[a-z0-9-]+$/i.test(iosClientId.slice(0, -suffix.length))) {
    throw new Error("EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID must be the registered iOS OAuth client ID");
  }
  const iosUrlScheme = `com.googleusercontent.apps.${iosClientId.slice(0, -suffix.length)}`;
  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      ["react-native-nitro-google-signin", { iosUrlScheme }],
    ],
  };
};
