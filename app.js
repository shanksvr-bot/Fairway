const STORAGE_KEY="fairway_courses_v1";
const screens=[...document.querySelectorAll(".screen")];
const navItems=[...document.querySelectorAll(".nav-item")];
let courses=loadCourses(),activeCourseId=null,activeHoleNumber=1,map=null,coursePreviewMap=null,drawnItems=null,drawControl=null,rangefinderMap=null,rangeHoleLayer=null,golferMarker=null,tapMarker=null,gpsWatchId=null,currentPosition=null,greenCenter=null,greenFront=null,greenBack=null;

function showScreen(id){
 if(id!=="rangefinder")stopRangeGPS();
 const target=document.getElementById(id);
 if(!target)return;
 screens.forEach(screen=>screen.classList.toggle("active",screen.id===id));
 const parent={ "course-detail":"courses","hole-editor":"courses","rangefinder":"play","scorecard":"play","shots":"play" }[id]||id;
 navItems.forEach(item=>item.classList.toggle("active",item.dataset.go===parent));
 window.scrollTo({top:0,behavior:"instant"});
}
document.querySelectorAll("[data-go]").forEach(button=>{
 button.addEventListener("click",event=>{
  event.preventDefault();
  showScreen(button.dataset.go);
 });
});
function loadCourses(){try{const saved=JSON.parse(localStorage.getItem(STORAGE_KEY));if(Array.isArray(saved)){saved.forEach(c=>{if(c.name&&/buckeye hills/i.test(c.name)&&!c.coordinates)c.coordinates=[39.38071,-83.44823];});return saved;}}catch(e){console.warn("Could not read saved courses",e);}return [{id:"buckeye-hills",name:"Buckeye Hills Country Club",location:"Greenfield, Ohio",coordinates:[39.38071,-83.44823],holes:createHoles(),importedFeatures:[],createdAt:new Date().toISOString()}];}
function createHoles(){return Array.from({length:18},(_,i)=>({number:i+1,par:null,strokeIndex:null,yardage:null,features:[]}));}
function saveCourses(){localStorage.setItem(STORAGE_KEY,JSON.stringify(courses));}
const COURSE_ATTRIBUTION='<div class="import-attribution">Course data from OpenGolfAPI. Upstream map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · ODbL 1.0.</div>';
function setImportStatus(message){document.getElementById("import-status").textContent=message;}
function escapeHTML(value){return String(value||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
const OPENGOLF_API="https://api.opengolfapi.org";
async function searchCourses(){
 const input=document.getElementById("course-search"),button=document.getElementById("search-courses"),host=document.getElementById("import-results");
 const query=input.value.trim();
 host.innerHTML="";
 if(!query){setImportStatus("Enter a golf course name to search.");input.focus();return;}
 if(!navigator.onLine){setImportStatus("You are offline. Connect to the internet and try again.");return;}
 button.disabled=true;button.textContent="Searching…";
 setImportStatus("Searching the course directory for “"+query+"”…");
 try{
  const url=OPENGOLF_API+"/v1/courses/search?q="+encodeURIComponent(query)+"&limit=20";
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
  let response;
  try{response=await fetch(url,{headers:{Accept:"application/json"},signal:controller.signal});}
  finally{clearTimeout(timeout);}
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(body.error||("Course directory returned HTTP "+response.status));
  const results=Array.isArray(body)?body:(Array.isArray(body.courses)?body.courses:[]);
  if(!results.length){
   setImportStatus("No course names matched “"+query+"”. This directory searches course names, not city names or ZIP codes. Try a shorter part of the official course name, such as “Buckeye”.");
   return;
  }
  setImportStatus("Found "+(body.count??results.length)+" possible match(es). Select Import beside the correct course.");
  results.forEach(result=>{
   const card=document.createElement("div");card.className="import-result";
   const copy=document.createElement("div");copy.className="import-result-copy";
   const strong=document.createElement("strong");strong.textContent=result.course_name||result.name||"Golf course";
   const small=document.createElement("small");small.textContent=[result.city,result.state,result.course_type,result.par_total?"Par "+result.par_total:null,result.total_yardage?Number(result.total_yardage).toLocaleString()+" yd":null].filter(Boolean).join(" · ");
   copy.append(strong,small);
   const importButton=document.createElement("button");importButton.type="button";importButton.className="primary-button compact";importButton.textContent="Import";
   importButton.addEventListener("click",()=>importCourseResult(result,importButton));
   card.append(copy,importButton);host.appendChild(card);
  });
  host.insertAdjacentHTML("beforeend",COURSE_ATTRIBUTION);
 }catch(error){
  console.error("Fairway course search failed:",error);
  const message=error.name==="AbortError"?"The course directory took too long to respond. Please try again.":(error.message||"Unknown network error");
  setImportStatus("Search failed: "+message+". Check your internet connection and try again.");
 }finally{
  button.disabled=false;button.textContent="Search";
 }
}
document.getElementById("search-courses").addEventListener("click",searchCourses);
document.getElementById("course-search").addEventListener("keydown",e=>{if(e.key==="Enter")searchCourses();});
function featureKind(properties){
 const raw=String(properties.kind||properties.feature_type||properties.type||properties.golf||properties.category||"").toLowerCase();
 if(raw==="hole"||raw.includes("play_line"))return"play_line";if(raw.includes("tee"))return"tee";if(raw.includes("green"))return"green";if(raw.includes("fairway"))return"fairway";if(raw.includes("bunker")||raw.includes("sand"))return"bunker";if(raw.includes("water")||raw.includes("pond")||raw.includes("lake"))return"water";if(raw.includes("path")||raw.includes("cart"))return"path";return null;
}
function featureHoleNumber(properties){const raw=properties.hole||properties.hole_number||properties.hole_num||properties.hole_no||properties.ref||"";const match=String(raw).match(/(?:^|\D)(1[0-8]|[1-9])(?:$|\D)/);return match?Number(match[1]):null;}
function normalizeTeeSets(payload){
 const raw=Array.isArray(payload)?payload:(payload.tees||payload.tee_sets||payload.teeSets||[]);
 return raw.map((tee,index)=>{
  const holes={};const rows=tee.holes||tee.scorecard||tee.distances||tee.yardages||tee.hole_yardages||[];
  if(Array.isArray(rows))rows.forEach(row=>{const n=Number(row.hole||row.number||row.hole_number);const y=Number(row.yardage??row.yards??row.distance??row.length);if(n>=1&&n<=18&&y>0)holes[n]=y;});
  else if(rows&&typeof rows==="object")Object.entries(rows).forEach(([key,value])=>{const n=Number(key),y=Number(typeof value==="object"?(value.yardage??value.yards??value.distance):value);if(n>=1&&n<=18&&y>0)holes[n]=y;});
  return {name:tee.name||tee.tee_name||tee.tee_color||tee.color||tee.tee||("Tee "+(index+1)),gender:tee.gender||null,rating:tee.rating??tee.course_rating??tee.mens_rating??null,slope:tee.slope??tee.slope_rating??tee.mens_slope??null,totalYardage:tee.total_yardage??tee.yardage_total??null,holes};
 }).filter(t=>Object.keys(t.holes).length||t.totalYardage||t.rating||t.slope);
}
function importFeatureCollection(data,course){
 const features=Array.isArray(data)?data:(data.features||data.geojson?.features||[]);
 features.forEach(raw=>{
  if(!raw||!raw.geometry)return;
  const props=raw.properties||{},kind=featureKind(props);if(!kind)return;
  const feature={type:"Feature",geometry:raw.geometry,properties:{...props,kind,source:"OpenGolfAPI"}};
  const number=featureHoleNumber(props);
  if(number&&course.holes[number-1])course.holes[number-1].features.push(feature);
  else course.importedFeatures.push(feature);
 });
}

async function importOSMHoleGeometry(course){
 if(!course.coordinates||course.coordinates.length!==2)return 0;
 const [lat,lon]=course.coordinates;
 const query='[out:json][timeout:20];(nwr(around:1200,'+lat+','+lon+')["golf"~"^(hole|green|fairway|tee|bunker|water_hazard)$"];);out geom;';
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),18000);
 let response;
 try{
  response=await fetch("https://overpass-api.de/api/interpreter",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded;charset=UTF-8"},body:"data="+encodeURIComponent(query),signal:controller.signal});
 }finally{clearTimeout(timeout);}
 if(!response.ok)throw new Error("OpenStreetMap geometry lookup returned HTTP "+response.status);
 const payload=await response.json(),existing=new Set();
 (course.importedFeatures||[]).concat(...(course.holes||[]).map(h=>h.features||[])).forEach(f=>{if(f.properties&&f.properties.osmId)existing.add(f.properties.osmId);});
 let imported=0;
 (payload.elements||[]).forEach(element=>{
  const tags=element.tags||{},raw=String(tags.golf||"").toLowerCase();
  const kindMap={hole:"play_line",green:"green",fairway:"fairway",tee:"tee",bunker:"bunker",water_hazard:"water"};
  const kind=kindMap[raw];if(!kind)return;
  const osmId=element.type+"/"+element.id;if(existing.has(osmId))return;
  let geometry=null;
  if(element.type==="node"&&Number.isFinite(element.lat)&&Number.isFinite(element.lon)){
   geometry={type:"Point",coordinates:[element.lon,element.lat]};
  }else if(element.type==="way"&&Array.isArray(element.geometry)&&element.geometry.length>=2){
   const coordinates=element.geometry.map(p=>[p.lon,p.lat]);
   const first=coordinates[0],last=coordinates[coordinates.length-1];
   const closed=coordinates.length>=4&&first[0]===last[0]&&first[1]===last[1];
   geometry=closed?{type:"Polygon",coordinates:[coordinates]}:{type:"LineString",coordinates};
  }
  if(!geometry)return;
  const feature={type:"Feature",geometry,properties:{kind,source:"OpenStreetMap",osmId,ref:tags.ref||tags["golf:hole"]||"",name:tags.name||""}};
  const number=featureHoleNumber({ref:tags.ref||tags["golf:hole"]||"",hole:tags["golf:hole"]||""});
  if(number&&course.holes[number-1])course.holes[number-1].features.push(feature);
  else course.importedFeatures.push(feature);
  existing.add(osmId);imported++;
 });
 course.mapDataSource="OpenStreetMap";
 return imported;
}

async function importCourseResult(result,button){
 button.disabled=true;button.textContent="Importing…";
 const id=result.id,name=result.course_name||result.name||"Golf course",sourceId=String(id);
 try{
  setImportStatus("Loading course details, tee boxes and hole-by-hole scorecard…");
  const base=OPENGOLF_API+"/v1/courses/"+encodeURIComponent(id);
  const [detailResponse,teesResponse,holesResponse]=await Promise.all([
   fetch(base,{headers:{Accept:"application/json"}}),
   fetch(base+"/tees",{headers:{Accept:"application/json"}}).catch(()=>null),
   fetch(base+"/holes",{headers:{Accept:"application/json"}}).catch(()=>null)
  ]);
  if(!detailResponse.ok)throw new Error("Course details returned HTTP "+detailResponse.status);
  const detail=await detailResponse.json();
  const teePayload=teesResponse&&teesResponse.ok?await teesResponse.json():{tees:[]};
  const holePayload=holesResponse&&holesResponse.ok?await holesResponse.json():{holes:[]};
  const courseName=detail.course_name||name;
  let course=courses.find(c=>c.sourceId===sourceId)||courses.find(c=>c.name.trim().toLowerCase()===courseName.trim().toLowerCase());
  if(!course)course={id:"opengolf-"+id,name:courseName,location:"",holes:createHoles(),importedFeatures:[],createdAt:new Date().toISOString()};
  course.name=courseName;
  course.location=[detail.city||result.city,detail.state||result.state].filter(Boolean).join(", ")||course.location||"";
  course.source="OpenGolfAPI";course.sourceId=sourceId;
  const lat=Number(detail.latitude??result.latitude),lon=Number(detail.longitude??result.longitude);
  course.coordinates=Number.isFinite(lat)&&Number.isFinite(lon)?[lat,lon]:null;
  course.par=detail.par_total||result.par_total||null;course.totalYardage=detail.total_yardage||result.total_yardage||null;course.courseType=detail.course_type||result.course_type||null;
  course.tees=normalizeTeeSets(teePayload);course.importedFeatures=course.importedFeatures||[];
  course.holes=course.holes&&course.holes.length===18?course.holes:createHoles();
  const scoreRows=[...(Array.isArray(detail.scorecard)?detail.scorecard:[]),...(Array.isArray(holePayload.holes)?holePayload.holes:[])];
  scoreRows.forEach(row=>{
   const n=Number(row.hole||row.number||row.hole_number);if(n<1||n>18)return;
   const h=course.holes[n-1];h.par=Number(row.par||row.par_value)||h.par||null;
   h.strokeIndex=Number(row.handicap||row.hcp||row.stroke_index||row.handicap_index)||h.strokeIndex||null;
   if(row.yardage||row.yards)h.yardage=Number(row.yardage||row.yards)||h.yardage||null;
  });
  course.tees.forEach((tee,index)=>Object.entries(tee.holes).forEach(([n,y])=>{const h=course.holes[Number(n)-1];if(h){h.teeYardages=h.teeYardages||{};h.teeYardages[tee.name]=y;if(index===0)h.yardage=y;}}));
  // Reject obviously corrupt hole pars instead of silently importing them.
  const importedParTotal=course.holes.reduce((sum,h)=>sum+(Number(h.par)||0),0);
  if(course.par&&course.holes.every(h=>Number(h.par)>=3&&Number(h.par)<=6)&&importedParTotal!==Number(course.par)){
   course.holes.forEach(h=>{h.par=null;});
   course.scorecardWarning="The directory's hole pars did not add up to the published course par ("+course.par+"), so Fairway withheld the unreliable hole pars.";
  }else{
   course.scorecardWarning="";
  }
  if(!courses.includes(course))courses.push(course);
  saveCourses();renderCourses();
  const mapped=course.holes.filter(h=>h.features&&h.features.length).length;
  renderImportSummary(course,mapped);openCourse(course.id);
 }catch(error){
  console.error(error);button.disabled=false;button.textContent="Retry";
  setImportStatus("We couldn't import that course right now. "+(error.message||"Please try again."));
 }
}
function renderImportSummary(course,mapped,osmFeatureCount=0){
 const pars=course.holes.filter(h=>h.par).length,teeCount=course.tees.length;
 const yardages=course.holes.filter(h=>h.teeYardages&&Object.keys(h.teeYardages).length).length;
 const warning=course.scorecardWarning?course.scorecardWarning+" ":"";
 const geometry=mapped?mapped+"/18 holes have hole-assigned geometry":(osmFeatureCount?osmFeatureCount+" OpenStreetMap features imported, but their hole numbers were not identified":"no hole-by-hole geometry is mapped in OpenStreetMap for this course");
 setImportStatus("Imported "+course.name+". "+warning+pars+"/18 valid hole pars, "+teeCount+" tee sets, tee yardages for "+yardages+"/18 holes; "+geometry+".");
}
function renderCourses(){const host=document.getElementById("course-list");host.innerHTML="";if(!courses.length){host.innerHTML='<div class="empty-card"><span class="empty-icon">⛳</span><strong>No courses yet</strong><p>Add a course to begin building your library.</p></div>';return;}courses.forEach(course=>{const mapped=course.holes.filter(h=>h.features&&h.features.length).length;const btn=document.createElement("button");btn.className="course-card";btn.innerHTML='<span class="course-thumb">⛳</span><span class="course-card-copy"><strong></strong><small></small></span><span class="course-arrow">›</span>';btn.querySelector("strong").textContent=course.name;btn.querySelector("small").textContent=(course.location||"Location not set")+" · "+mapped+"/18 holes mapped"+(course.source?" · Imported":"");btn.addEventListener("click",()=>openCourse(course.id));host.appendChild(btn);});}
function currentCourse(){return courses.find(c=>c.id===activeCourseId);}
function openCourse(id){activeCourseId=id;const c=currentCourse();if(!c)return;document.getElementById("detail-course-name").textContent=c.name;document.getElementById("detail-course-location").textContent=(c.location||"Location not set")+(c.source?" · Imported from OpenGolfAPI":"")+(c.par?" · Par "+c.par:"")+(c.totalYardage?" · "+Number(c.totalYardage).toLocaleString()+" yd":"")+(c.tees&&c.tees.length?" · "+c.tees.length+" tee sets":"");const loose=(c.importedFeatures||[]).length,mapped=c.holes.filter(h=>h.features&&h.features.length).length;document.getElementById("imported-map-note").textContent=(c.scorecardWarning?c.scorecardWarning+" ":"")+(mapped?mapped+" of 18 holes have mapped features.":"")+(loose?" "+loose+" additional OpenStreetMap features are available, but their hole numbers were not identified.":(!mapped?" No hole-by-hole geometry was found in the public map data for this course. You can trace it from free NAIP imagery in the hole editor.":""));renderHoles();renderImportedCourseMap(c);showScreen("course-detail");}
function renderImportedCourseMap(course){
 const host=document.getElementById("imported-map-preview");
 if(coursePreviewMap){coursePreviewMap.remove();coursePreviewMap=null;}
 const features=[...(course.importedFeatures||[]),...(course.holes||[]).flatMap(h=>h.features||[])];
 const center=course.coordinates&&course.coordinates.length===2?course.coordinates:[39.38071,-83.44823];
 host.innerHTML='<div class="section-heading"><h2>Course Location</h2><span class="muted small">'+(features.length?features.length+" mapped features":"Location only")+'</span></div><div id="imported-course-map" class="imported-course-map"></div><p class="field-help">'+(features.length?"Imported map features are shown where available.":"This marks the course location, not the individual hole layouts. Fairway, green and hazard geometry is not currently available from the public course record.")+'</p>';
 setTimeout(()=>{
  const mapHost=document.getElementById("imported-course-map");
  if(!window.L||!mapHost)return;
  coursePreviewMap=L.map("imported-course-map",{maxZoom:19}).setView(center,17);
  addNAIPImagery(coursePreviewMap).addTo(coursePreviewMap);
  L.marker(center).addTo(coursePreviewMap).bindPopup(course.name).openPopup();
  if(features.length){
   const layer=L.geoJSON({type:"FeatureCollection",features},{style:featureStyle,pointToLayer:(f,latlng)=>L.circleMarker(latlng,{radius:7,...featureStyle(f)})}).addTo(coursePreviewMap);
   const bounds=layer.getBounds();if(bounds.isValid())coursePreviewMap.fitBounds(bounds.pad(.18),{maxZoom:18});
  }
 },160);
}
function renderHoles(){const c=currentCourse();if(!c)return;const mapped=c.holes.filter(h=>h.features&&h.features.length).length;document.getElementById("course-hole-count").textContent=mapped+" / 18";document.getElementById("course-progress-fill").style.width=(mapped/18*100)+"%";const grid=document.getElementById("hole-grid");grid.innerHTML="";c.holes.forEach(h=>{const b=document.createElement("button");b.className="hole-tile"+(h.features&&h.features.length?" complete":"");b.innerHTML='<strong></strong><small></small>';b.querySelector("strong").textContent="Hole "+h.number;b.querySelector("small").textContent=(h.par?"Par "+h.par:"Set par")+(h.yardage?" · "+h.yardage+" yd":"");b.addEventListener("click",()=>openHole(h.number));grid.appendChild(b);});}
function addCourse(){const name=prompt("Enter the golf course name:");if(!name||!name.trim())return;const location=prompt("Enter the city and state (optional):","")||"";const course={id:"course-"+Date.now(),name:name.trim(),location:location.trim(),holes:createHoles(),importedFeatures:[],createdAt:new Date().toISOString()};courses.push(course);saveCourses();renderCourses();openCourse(course.id);}
document.getElementById("add-course").addEventListener("click",addCourse);
document.getElementById("add-holes").addEventListener("click",()=>{const c=currentCourse();if(!c)return;if(c.holes.length!==18)c.holes=createHoles();saveCourses();renderHoles();});
document.getElementById("edit-course-info").addEventListener("click",()=>{const c=currentCourse();if(!c)return;const name=prompt("Course name:",c.name);if(name===null)return;const location=prompt("Course location:",c.location||"");if(location===null)return;c.name=name.trim()||c.name;c.location=location.trim();saveCourses();openCourse(c.id);renderCourses();});
function openHole(number){activeHoleNumber=number;const c=currentCourse(),h=c.holes.find(x=>x.number===number);if(!h)return;document.getElementById("hole-title").textContent="Hole "+number;document.getElementById("hole-par").value=h.par||4;document.getElementById("hole-index").value=h.strokeIndex||"";document.getElementById("hole-yardage").value=h.yardage||"";showScreen("hole-editor");setTimeout(()=>initHoleMap(h.features||[]),150);}
function featureStyle(feature){const t=feature.properties&&feature.properties.kind;const styles={tee:{color:"#176b4b",fillColor:"#176b4b",fillOpacity:.9},green_front:{color:"#fff",fillColor:"#2d9b53",fillOpacity:1},green_center:{color:"#fff",fillColor:"#176b4b",fillOpacity:1},green_back:{color:"#fff",fillColor:"#65bb72",fillOpacity:1},pin:{color:"#fff",fillColor:"#e74c3c",fillOpacity:1},green:{color:"#398b45",fillColor:"#72bb69",fillOpacity:.55},fairway:{color:"#699d48",fillColor:"#b4d69b",fillOpacity:.45},bunker:{color:"#b18a35",fillColor:"#e5c77b",fillOpacity:.75},water:{color:"#2788ad",fillColor:"#65b6d2",fillOpacity:.65},path:{color:"#8d795c",weight:4},play_line:{color:"#f0d66a",weight:4,dashArray:"6 5"}};return styles[t]||{color:"#176b4b"};}
function initHoleMap(features){
 if(!window.L){document.getElementById("hole-map").innerHTML="Map library could not load. Connect to the internet and refresh.";return;}
 if(map){map.remove();map=null;}
 const c=currentCourse(),center=currentPosition||((c&&c.coordinates)?c.coordinates:[39.38071,-83.44823]);
 map=L.map("hole-map",{zoomControl:true,maxZoom:19}).setView(center,18);
 addNAIPImagery(map).addTo(map);
 drawnItems=new L.FeatureGroup().addTo(map);
 if(features&&features.length){
  const geo={type:"FeatureCollection",features};
  L.geoJSON(geo,{style:featureStyle,pointToLayer:(f,latlng)=>L.circleMarker(latlng,{radius:9,...featureStyle(f)})}).eachLayer(layer=>drawnItems.addLayer(layer));
  const bounds=drawnItems.getBounds();if(bounds.isValid())map.fitBounds(bounds.pad(.2),{maxZoom:18});
 }
 drawControl=new L.Control.Draw({position:"topleft",draw:{polyline:{shapeOptions:{color:"#8d795c",weight:4}},polygon:{allowIntersection:false,showArea:true,shapeOptions:{color:"#699d48"}},rectangle:false,circle:false,circlemarker:false,marker:{repeatMode:false}},edit:{featureGroup:drawnItems,remove:true}});
 map.addControl(drawControl);
 map.on(L.Draw.Event.CREATED,e=>{
  const layer=e.layer,type=e.layerType;let kind="fairway";
  if(type==="marker"){
   const answer=prompt("Point type: tee, green_front, green_center, green_back, or pin","tee");if(!answer)return;
   kind=answer.toLowerCase().trim();
   if(!["tee","green_front","green_center","green_back","pin"].includes(kind)){alert("Choose tee, green_front, green_center, green_back, or pin.");return;}
   layer.setIcon(L.divIcon({className:"course-point-icon",html:'<span class="course-point '+kind+'"></span>',iconSize:[20,20],iconAnchor:[10,10]}));
  }else{
   const answer=prompt("Area type: green, fairway, bunker, water, or path","green");if(!answer)return;
   kind=answer.toLowerCase().trim();
   if(!["green","fairway","bunker","water","path"].includes(kind)){alert("Choose green, fairway, bunker, water, or path.");return;}
   layer.setStyle(featureStyle({properties:{kind}}));
  }
  layer.feature={type:"Feature",properties:{kind},geometry:layer.toGeoJSON().geometry};drawnItems.addLayer(layer);
 });
}
document.getElementById("back-to-course").addEventListener("click",()=>{if(map){map.remove();map=null;}openCourse(activeCourseId);});
document.getElementById("save-hole").addEventListener("click",()=>{const c=currentCourse();if(!c||!map)return;const h=c.holes.find(x=>x.number===activeHoleNumber);h.par=Number(document.getElementById("hole-par").value)||null;h.strokeIndex=Number(document.getElementById("hole-index").value)||null;h.yardage=Number(document.getElementById("hole-yardage").value)||null;h.features=drawnItems.getLayers().map(layer=>{const f=layer.toGeoJSON();f.properties={...(f.properties||{}),kind:(layer.feature&&layer.feature.properties&&layer.feature.properties.kind)||"fairway"};return f;});saveCourses();if(map){map.remove();map=null;}openCourse(activeCourseId);});
document.getElementById("clear-map").addEventListener("click",()=>{if(!drawnItems)return;if(confirm("Remove all drawings from this hole?"))drawnItems.clearLayers();});
document.getElementById("locate-map").addEventListener("click",()=>{if(!navigator.geolocation){alert("GPS is not available in this browser.");return;}navigator.geolocation.getCurrentPosition(pos=>{if(map)map.setView([pos.coords.latitude,pos.coords.longitude],18);},err=>alert(err.message),{enableHighAccuracy:true,timeout:15000});});


function addNAIPImagery(targetMap){
 const NAIPLayer=L.GridLayer.extend({
  createTile(coords,done){
   const tile=document.createElement("img");tile.alt="";tile.setAttribute("role","presentation");
   const size=this.getTileSize().x;
   const northWest=targetMap.unproject(L.point(coords.x*size,coords.y*size),coords.z);
   const southEast=targetMap.unproject(L.point((coords.x+1)*size,(coords.y+1)*size),coords.z);
   const nw=L.CRS.EPSG3857.project(northWest),se=L.CRS.EPSG3857.project(southEast);
   const bbox=[nw.x,se.y,se.x,nw.y].map(v=>v.toFixed(2)).join(",");
   tile.onload=()=>done(null,tile);tile.onerror=error=>done(error,tile);
   tile.src="https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage?bbox="+bbox+"&bboxSR=3857&imageSR=3857&size="+size+","+size+"&format=jpg&f=image";
   return tile;
  }
 });
 return new NAIPLayer({tileSize:256,minZoom:4,maxZoom:19,attribution:'Imagery: USDA, USGS The National Map (NAIP)'});
}
function pointForKind(features,kind){
 const feature=(features||[]).find(f=>f.properties&&f.properties.kind===kind&&f.geometry&&f.geometry.type==="Point");
 return feature?L.latLng(feature.geometry.coordinates[1],feature.geometry.coordinates[0]):null;
}

function yardsBetween(a,b){return Math.round(a.distanceTo(b)*1.0936133);}
function formatYards(value){return Number.isFinite(value)?value.toLocaleString()+" yd":"—";}
function stopRangeGPS(){if(gpsWatchId!==null&&navigator.geolocation){navigator.geolocation.clearWatch(gpsWatchId);gpsWatchId=null;}}
function updateRangeDistances(){
 const greenEl=document.getElementById("green-distance"),note=document.getElementById("green-distance-note"),tap=document.getElementById("tap-distance");
 if(currentPosition&&greenCenter){greenEl.textContent=formatYards(yardsBetween(currentPosition,greenCenter));note.textContent="GPS to mapped green center";}else{greenEl.textContent="—";note.textContent=greenCenter?"Waiting for GPS":"No mapped green for this hole";}document.getElementById("green-front-distance").textContent=currentPosition&&greenFront?formatYards(yardsBetween(currentPosition,greenFront)):"—";document.getElementById("green-back-distance").textContent=currentPosition&&greenBack?formatYards(yardsBetween(currentPosition,greenBack)):"—";
 if(currentPosition&&tapMarker){tap.textContent=formatYards(yardsBetween(currentPosition,tapMarker.getLatLng()));document.getElementById("tap-distance-note").textContent="Straight-line distance from your current GPS position.";}
}
function startRangeGPS(){
 stopRangeGPS();
 const status=document.getElementById("gps-status"),accuracy=document.getElementById("gps-accuracy");
 if(!navigator.geolocation){status.textContent="GPS unavailable";return;}
 status.textContent="Acquiring location…";
 gpsWatchId=navigator.geolocation.watchPosition(pos=>{
  currentPosition=L.latLng(pos.coords.latitude,pos.coords.longitude);
  accuracy.textContent="±"+Math.round(pos.coords.accuracy)+" m";
  status.textContent=pos.coords.accuracy<=15?"GPS ready":"GPS signal updating";
  if(!golferMarker){golferMarker=L.circleMarker(currentPosition,{radius:8,color:"#fff",weight:3,fillColor:"#1676d2",fillOpacity:1}).addTo(rangefinderMap).bindTooltip("You",{permanent:false});const h=currentCourse()&&currentCourse().holes.find(x=>Number(x.number)===Number(activeHoleNumber));if(h&&!(h.features||[]).length)rangefinderMap.setView(currentPosition,18);}
  else golferMarker.setLatLng(currentPosition);
  updateRangeDistances();
 },err=>{status.textContent=err.code===1?"Location permission denied":(err.message||"Waiting for GPS");},{enableHighAccuracy:true,maximumAge:1500,timeout:20000});
}
function populateRangeCourses(){
 const select=document.getElementById("range-course-select");select.innerHTML="";
 courses.forEach(c=>{const o=document.createElement("option");o.value=c.id;o.textContent=c.name;select.appendChild(o);});
 if(activeCourseId&&courses.some(c=>c.id===activeCourseId))select.value=activeCourseId;
 else if(courses.length){activeCourseId=courses[0].id;select.value=activeCourseId;}
}
function populateRangeHoles(){
 const c=currentCourse(),select=document.getElementById("range-hole-select");select.innerHTML="";
 if(!c)return;
 (c.holes||createHoles()).forEach(h=>{const o=document.createElement("option");o.value=h.number;o.textContent="Hole "+h.number;select.appendChild(o);});
 select.value=String(activeHoleNumber);
}
function openRangefinder(){
 if(!courses.length){showScreen("courses");return;}
 populateRangeCourses();populateRangeHoles();showScreen("rangefinder");
 setTimeout(()=>{renderRangeHole();startRangeGPS();if(rangefinderMap)rangefinderMap.invalidateSize();},140);
}
function renderRangeHole(){
 const c=currentCourse();if(!c)return;
 const h=(c.holes||[]).find(x=>Number(x.number)===Number(activeHoleNumber))||{number:activeHoleNumber,features:[]};
 document.getElementById("rf-hole-title").textContent="Hole "+h.number;
 document.getElementById("rf-hole-meta").textContent=[h.par?"Par "+h.par:null,h.yardage?formatYards(h.yardage):null].filter(Boolean).join(" · ")||"Satellite hole view";
 const note=document.getElementById("range-data-note");
 note.textContent=(!c.coordinates?"Course coordinates are missing for this course. Add a reliable course location before relying on this map. ":"")+(h.features&&h.features.length?"Mapped hole features are displayed over high-resolution USGS NAIP imagery. Distances use mapped green points or the green-area center; confirm mapping accuracy before play.":"This course record has no mapped layout for Hole "+h.number+". GPS position and tap-to-measure are active. Fairway will not invent a green location or yardage.");
 greenCenter=null;greenFront=null;greenBack=null;
 if(rangeHoleLayer){rangeHoleLayer.clearLayers();}
 if(!rangefinderMap){
  const center=c.coordinates&&c.coordinates.length===2?c.coordinates:[39.38071,-83.44823];
  rangefinderMap=L.map("rangefinder-map",{zoomControl:true,maxZoom:19}).setView(currentPosition||center,18);
  addNAIPImagery(rangefinderMap).addTo(rangefinderMap);
  rangeHoleLayer=L.featureGroup().addTo(rangefinderMap);
  rangefinderMap.on("click",e=>{
   if(tapMarker)rangefinderMap.removeLayer(tapMarker);
   tapMarker=L.marker(e.latlng,{icon:L.divIcon({className:"range-target-pin",html:"<span>＋</span>",iconSize:[30,30],iconAnchor:[15,15]})}).addTo(rangefinderMap);
   document.getElementById("tap-distance").textContent=currentPosition?formatYards(yardsBetween(currentPosition,e.latlng)):"Waiting for GPS";
   document.getElementById("tap-distance-note").textContent=currentPosition?"Straight-line distance from your current GPS position.":"Allow location access to calculate distance.";
  });
 }else{
  const center=c.coordinates&&c.coordinates.length===2?c.coordinates:[39.38071,-83.44823];
  if(!rangefinderMap.getCenter()||!rangefinderMap.getBounds().contains(center))rangefinderMap.setView(currentPosition||center,18);
 }
 const features=h.features||[];
 if(features.length){
  const layer=L.geoJSON({type:"FeatureCollection",features},{style:featureStyle,pointToLayer:(f,ll)=>L.circleMarker(ll,{radius:8,...featureStyle(f)})});
  layer.eachLayer(l=>rangeHoleLayer.addLayer(l));
  greenFront=pointForKind(features,"green_front");greenCenter=pointForKind(features,"green_center");greenBack=pointForKind(features,"green_back");
  const greens=features.filter(f=>f.properties&&f.properties.kind==="green");
  if(!greenCenter&&greens.length){const gl=L.geoJSON({type:"FeatureCollection",features:greens});const b=gl.getBounds();if(b.isValid())greenCenter=b.getCenter();}
  const bounds=rangeHoleLayer.getBounds();if(bounds.isValid())rangefinderMap.fitBounds(bounds.pad(.18),{maxZoom:18});
 }else{
  const center=c.coordinates&&c.coordinates.length===2?c.coordinates:[39.38071,-83.44823];
  rangefinderMap.setView(currentPosition||center,18);
 }
 if(golferMarker&&currentPosition)golferMarker.setLatLng(currentPosition);
 updateRangeDistances();
}
document.getElementById("open-rangefinder").addEventListener("click",openRangefinder);
document.getElementById("range-course-select").addEventListener("change",e=>{activeCourseId=e.target.value;activeHoleNumber=1;populateRangeHoles();renderRangeHole();});
document.getElementById("range-hole-select").addEventListener("change",e=>{activeHoleNumber=Number(e.target.value);renderRangeHole();});
document.getElementById("rf-prev").addEventListener("click",()=>{activeHoleNumber=Math.max(1,activeHoleNumber-1);document.getElementById("range-hole-select").value=String(activeHoleNumber);renderRangeHole();});
document.getElementById("rf-next").addEventListener("click",()=>{activeHoleNumber=Math.min(18,activeHoleNumber+1);document.getElementById("range-hole-select").value=String(activeHoleNumber);renderRangeHole();});
document.getElementById("rf-recenter").addEventListener("click",()=>{if(!rangefinderMap)return;if(currentPosition)rangefinderMap.setView(currentPosition,18);else{const c=currentCourse();if(c&&c.coordinates)rangefinderMap.setView(c.coordinates,18);}});
document.getElementById("open-round-scorecard").addEventListener("click",()=>showScreen("scorecard"));

function updateConnection(){const online=navigator.onLine,el=document.getElementById("connection");el.innerHTML='<i></i> '+(online?"Online":"Offline");el.classList.toggle("offline",!online);}window.addEventListener("online",updateConnection);window.addEventListener("offline",updateConnection);updateConnection();
document.getElementById("request-location").addEventListener("click",()=>{const status=document.getElementById("gps-status");if(!navigator.geolocation){status.textContent="Location is not supported by this browser.";return;}status.textContent="Requesting GPS location…";navigator.geolocation.getCurrentPosition(pos=>{status.textContent="GPS acquired · ±"+Math.round(pos.coords.accuracy)+" m accuracy.";},err=>{status.textContent=err.message||"Unable to get your location. Check location permissions.";},{enableHighAccuracy:true,timeout:15000,maximumAge:5000});});
renderCourses();
if("serviceWorker" in navigator&&location.protocol!=="file:"){window.addEventListener("load",()=>navigator.serviceWorker.register("./service-worker.js").catch(err=>console.error("Service worker registration failed",err)));}