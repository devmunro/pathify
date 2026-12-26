import * as WebBrowser from "expo-web-browser";
import { useEffect } from "react";
import { Text } from "react-native";

export default function GoogleCallback() {
  useEffect(() => {
    WebBrowser.maybeCompleteAuthSession();
  }, []);
  return <Text>Finishing Google sign-in. Return to Pathify if this window stays open.</Text>;
}
