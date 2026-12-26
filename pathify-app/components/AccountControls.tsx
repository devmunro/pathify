import React, { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { THEME } from "@/constants/Theme";
import { api } from "@/utils/api";
import { exportAccount } from "@/utils/accountExport";

type Link = { share_id: string; title: string; start_time: string; is_live: boolean };

export function AccountControls({ owner, logout }: { owner: string; logout: () => Promise<void> }) {
  const [links, setLinks] = useState<Link[] | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState<string>();

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch { setMessage("Could not confirm this request. Check your connection and try again."); }
    finally { setBusy(false); }
  }

  const button = (label: string, onPress: () => void, destructive = false) => (
    <Pressable disabled={busy} accessibilityRole="button" style={styles.action} onPress={onPress}>
      <Text style={[styles.label, destructive && { color: THEME.error }]}>{label}</Text>
    </Pressable>
  );

  return <View style={styles.panel}>
    <Text style={styles.title}>Sharing and account data</Text>
    <Text style={styles.copy}>When sharing stops, the link keeps a summary without your route or location. Revoke it to remove access.</Text>
    {button(links ? "Refresh shared hikes" : "Manage shared hikes", () => void run(async () => {
      const rows = await api.listShares(owner);
      setLinks(rows);
      if (!rows.length) setMessage("No shared hikes.");
    }))}
    {links?.map(link => <View key={link.share_id} style={styles.row}>
      <Text style={styles.label}>{link.title}</Text>
      <Text style={styles.copy}>{new Date(link.start_time).toLocaleString()} · {link.is_live ? "Live" : "Finished"}</Text>
      {selected === link.share_id ? <>
        {button("Revoke permanently", () => void run(async () => {
          await api.delete("/hike/live/" + link.share_id, true, owner);
          setLinks(links.filter(item => item.share_id !== link.share_id));
          setSelected(undefined);
          setMessage("Link revoked.");
        }), true)}
        {button("Cancel", () => setSelected(undefined))}
      </> : button("Revoke link", () => setSelected(link.share_id), true)}
    </View>)}
    <Text style={styles.copy}>Exports include synced data and precise locations. Save the file somewhere private.</Text>
    {button("Download account data (JSON)", () => void run(() => exportAccount(owner, "json")))}
    {button("Download recorded tracks (GPX)", () => void run(() => exportAccount(owner, "gpx")))}
    {confirmation === null ? button("Delete account", () => setConfirmation(""), true) : <>
      <Text style={styles.copy}>This permanently deletes your account, synced hikes and shared links. Local downloads and backup copies may remain. Type DELETE to confirm.</Text>
      <TextInput accessibilityLabel="Confirm account deletion" autoCapitalize="characters" autoCorrect={false}
        value={confirmation} onChangeText={setConfirmation} style={styles.input} editable={!busy} />
      {confirmation === "DELETE" && button("Permanently delete my account", () => void run(async () => {
        await api.post("/users/me/deletion", {confirmation}, true, owner);
        await logout();
      }), true)}
      {button("Cancel deletion", () => setConfirmation(null))}
    </>}
    {busy && <ActivityIndicator color={THEME.primary} />}
    {message && <Text accessibilityLiveRegion="polite" style={styles.copy}>{message}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  panel: { marginTop: 20, padding: 18, backgroundColor: THEME.surface, borderRadius: 18 },
  row: { borderTopWidth: 1, borderColor: THEME.surface_container_highest, paddingTop: 12 },
  title: { color: THEME.primary, fontSize: 19, fontWeight: "700", marginBottom: 10 },
  copy: { color: THEME.on_surface, lineHeight: 21 },
  action: { minHeight: 48, justifyContent: "center" },
  label: { color: THEME.primary, fontWeight: "700", fontSize: 16 },
  input: { padding: 12, marginTop: 10, borderWidth: 1, borderRadius: 10, borderColor: THEME.primary },
});
