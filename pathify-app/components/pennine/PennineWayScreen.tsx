import { useState } from "react";
import { View, Text, Pressable, ScrollView, StyleSheet, useWindowDimensions, Linking } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import PennineMap from "./PennineMap";
import { bowes, getSelection, stages, type Selection, type MapStyle } from "./model";

const officialGuide="https://www.gov.uk/government/publications/visit-a-national-trail-in-england/pennine-way-national-trail";
const officialData="https://www.data.gov.uk/dataset/ac8c851c-99a0-4488-8973-6c8863529c45/national-trails";

function MapButton({icon,label,onPress,selected=false}:{icon: keyof typeof Ionicons.glyphMap;label:string;onPress:()=>void;selected?:boolean}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{selected}} onPress={onPress} style={[styles.mapButton,selected&&styles.activeButton]}>
    <Ionicons name={icon} size={21} color={selected?"#fff":"#153d31"}/>
  </Pressable>;
}

export default function PennineWayScreen() {
  const {width}=useWindowDimensions();
  const wide=width>=820;
  const [selection,setSelection]=useState<Selection>("all");
  const [mapStyle,setMapStyle]=useState<MapStyle>("outdoors");
  const [terrain,setTerrain]=useState(false);
  const [focusVersion,setFocusVersion]=useState(0);
  const [expanded,setExpanded]=useState(wide);
  const current=getSelection(selection);
  function choose(next:Selection){
    setSelection(next); setFocusVersion(v=>v+1);
    if(!wide) setExpanded(false);
  }
  return <SafeAreaView style={styles.root}>
    <View style={styles.header}>
      <View style={styles.brand}>
        <Ionicons name="trail-sign-outline" size={24} color="#1b6248"/>
        <View><Text style={styles.title}>Pennine Way</Text><Text style={styles.subheading}>NATIONAL TRAIL  ·  ENGLAND / SCOTLAND</Text></View>
      </View>
      <MapButton icon="map-outline" label="Show full Pennine Way" onPress={()=>choose("all")}/>
    </View>
    <View style={[styles.workspace,wide&&styles.desktop]}>
      <View style={styles.map}>
        <PennineMap selection={selection} mapStyle={mapStyle} terrain={terrain} focusVersion={focusVersion}/>
        <View style={styles.mapControls}>
          <MapButton icon={mapStyle==="outdoors"?"layers-outline":"map-outline"} label={mapStyle==="outdoors"?"Show satellite view":"Show outdoors view"} onPress={()=>setMapStyle(s=>s==="outdoors"?"satellite":"outdoors")} selected={mapStyle==="satellite"}/>
          <MapButton icon="cube-outline" label={terrain?"Disable 3D terrain":"Enable 3D terrain"} onPress={()=>setTerrain(v=>!v)} selected={terrain}/>
          <MapButton icon="locate-outline" label="Refocus selected route" onPress={()=>setFocusVersion(v=>v+1)}/>
        </View>
        <View pointerEvents="none" style={styles.legend}><View style={styles.legendLine}/><Text style={styles.legendText}>Main alignment</Text><View style={styles.bowesLine}/><Text style={styles.legendText}>Bowes Loop</Text></View>
      </View>
      <View style={[styles.panel,wide&&styles.sidebar,!wide&&expanded&&styles.mobileExpanded]}>
        <Pressable style={styles.summary} accessibilityRole="button" accessibilityLabel="Show or hide trail stages" accessibilityState={{expanded}} onPress={()=>setExpanded(v=>!v)}>
          <View style={styles.summaryText}><Text style={styles.eyebrow}>{selection==="all"?"FULL TRAIL":selection==="bowes"?"ALTERNATIVE":"STAGE "+String(selection).padStart(2,"0")}</Text>
            <Text style={styles.stageTitle}>{current.name}</Text>
            <Text style={styles.distance}>{selection==="bowes" ? bowes.mappedKm+" km mapped branch" : current.guideKm+" km · guide distance"}{selection==="all"?" · 16 stages":""}</Text>
          </View>
          <Ionicons name={expanded?"chevron-down":"chevron-up"} size={24} color="#153d31"/>
        </Pressable>
        {expanded&&<ScrollView style={styles.list} contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled">
          <Pressable accessibilityRole="button" accessibilityState={{selected:selection==="all"}} onPress={()=>choose("all")} style={[styles.row,selection==="all"&&styles.selectedRow]}><Ionicons name="map-outline" size={22} color="#1b6248"/><Text style={styles.rowName}>Entire Pennine Way</Text><Text style={styles.rowKm}>431 km</Text></Pressable>
          {stages.map(stage=><View key={stage.id}>
            <Pressable accessibilityRole="button" accessibilityState={{selected:selection===stage.id}} onPress={()=>choose(stage.id)} style={[styles.row,selection===stage.id&&styles.selectedRow]}>
              <Text style={styles.number}>{String(stage.id).padStart(2,"0")}</Text><Text style={styles.rowName}>{stage.name}</Text><Text style={styles.rowKm}>{stage.guideKm} km</Text>
            </Pressable>
            {stage.id===9&&<Pressable accessibilityRole="button" accessibilityState={{selected:selection==="bowes"}} onPress={()=>choose("bowes")} style={[styles.row,styles.altRow,selection==="bowes"&&styles.selectedRow]}><Ionicons name="git-branch-outline" size={21} color="#a35e19"/><View style={{flex:1}}><Text style={styles.rowName}>Bowes Loop</Text><Text style={styles.note}>Alternative via Bowes</Text></View><Text style={styles.rowKm}>{bowes.mappedKm.toFixed(1)} km</Text></Pressable>}
          </View>)}
          <Text style={styles.note}>Guide distances are rounded. Stage endpoints are approximate, snapped to Natural England geometry. The mapped direct alignment is shorter than the published total. Check signposts, current diversions, and official maps before walking.</Text>
          <Pressable accessibilityRole="link" onPress={()=>void Linking.openURL(officialGuide)}><Text style={styles.link}>Official trail guide ↗</Text></Pressable>
          <Pressable accessibilityRole="link" onPress={()=>void Linking.openURL(officialData)}><Text style={styles.note}>© Natural England; contains Ordnance Survey data © Crown copyright and database right 2026. Open Government Licence v3.0. Stage anchors include © OpenStreetMap contributors.</Text></Pressable>
        </ScrollView>}
      </View>
    </View>
  </SafeAreaView>;
}

const styles=StyleSheet.create({
 root:{flex:1,backgroundColor:"#f7f8f3"},header:{height:70,paddingHorizontal:18,flexDirection:"row",alignItems:"center",justifyContent:"space-between",borderBottomWidth:1,borderBottomColor:"#dde3da"},brand:{flexDirection:"row",alignItems:"center",gap:12},title:{fontSize:23,fontWeight:"800",color:"#173d30"},subheading:{fontSize:9,fontWeight:"700",letterSpacing:1,color:"#597361",marginTop:2},workspace:{flex:1},desktop:{flexDirection:"row-reverse"},map:{flex:1,overflow:"hidden",backgroundColor:"#d8e1cb"},mapControls:{position:"absolute",top:14,right:14,gap:9},mapButton:{width:46,height:46,alignItems:"center",justifyContent:"center",borderRadius:13,backgroundColor:"#fff",borderWidth:1,borderColor:"#d5ddd2"},activeButton:{backgroundColor:"#1b6248",borderColor:"#1b6248"},legend:{position:"absolute",bottom:12,left:12,flexDirection:"row",alignItems:"center",gap:6,borderRadius:8,backgroundColor:"#fff",padding:8},legendLine:{width:18,height:4,backgroundColor:"#27775a",borderRadius:2},bowesLine:{width:18,height:4,backgroundColor:"#bf741f",borderRadius:2,marginLeft:6},legendText:{fontSize:10,color:"#254536",fontWeight:"600"},panel:{backgroundColor:"#f7f8f3",borderTopWidth:1,borderColor:"#dce2d7",maxHeight:130},sidebar:{width:365,maxHeight:undefined,borderTopWidth:0,borderRightWidth:1},mobileExpanded:{maxHeight:"49%"},summary:{paddingHorizontal:18,paddingVertical:14,flexDirection:"row",alignItems:"center",gap:10},summaryText:{flex:1},eyebrow:{fontSize:10,letterSpacing:1.1,fontWeight:"800",color:"#42775a"},stageTitle:{fontSize:19,fontWeight:"800",color:"#173d30",marginVertical:4},distance:{fontSize:13,color:"#526c5c"},list:{flexShrink:1},listContent:{padding:12,gap:4},row:{flexDirection:"row",alignItems:"center",gap:12,padding:11,minHeight:52,borderRadius:10,borderWidth:1,borderColor:"transparent"},selectedRow:{backgroundColor:"#e0ecd9",borderColor:"#bcd3b7"},altRow:{marginLeft:18,backgroundColor:"#f4eadc"},number:{fontSize:12,fontWeight:"800",color:"#577663",width:24},rowName:{fontSize:13,fontWeight:"700",color:"#263e31",flex:1},rowKm:{fontSize:12,fontWeight:"600",color:"#58705f"},note:{fontSize:11,lineHeight:17,color:"#5e6e64",marginVertical:6},link:{fontSize:12,fontWeight:"700",color:"#176b4c",paddingVertical:5},
});
