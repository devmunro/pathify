import { View, Text, StyleSheet } from "react-native";
export default function MapUnavailable({ message = "Mapbox access token required. Choose a stage to view its planning distance." }: { message?: string }) {
  return <View style={styles.container}><Text style={styles.title}>Pennine Way</Text><Text style={styles.body}>{message}</Text></View>;
}
const styles=StyleSheet.create({container:{flex:1,backgroundColor:"#d8e1cb",alignItems:"center",justifyContent:"center",padding:28},title:{fontSize:30,fontWeight:"700",color:"#153d31"},body:{textAlign:"center",color:"#395a48",maxWidth:300,marginTop:10,lineHeight:21}});
