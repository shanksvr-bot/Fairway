const screens=[...document.querySelectorAll(".screen")];
const navItems=[...document.querySelectorAll(".nav-item")];
function showScreen(id){
  screens.forEach(s=>s.classList.toggle("active",s.id===id));
  navItems.forEach(n=>n.classList.toggle("active",n.dataset.go===id));
  window.scrollTo({top:0,behavior:"instant"});
}
document.querySelectorAll("[data-go]").forEach(el=>el.addEventListener("click",()=>showScreen(el.dataset.go)));
document.getElementById("open-rangefinder").addEventListener("click",()=>showScreen("rangefinder"));
document.getElementById("open-scorecard").addEventListener("click",()=>showScreen("scorecard"));
document.getElementById("open-shots").addEventListener("click",()=>showScreen("shots"));
document.getElementById("add-course").addEventListener("click",()=>alert("The course editor is the next development milestone."));
function updateConnection(){
  const online=navigator.onLine;
  const el=document.getElementById("connection");
  el.innerHTML=`<i></i> ${online?"Online":"Offline"}`;
  el.classList.toggle("offline",!online);
}
window.addEventListener("online",updateConnection);
window.addEventListener("offline",updateConnection);
updateConnection();
document.getElementById("request-location").addEventListener("click",()=>{
  const status=document.getElementById("gps-status");
  if(!("geolocation" in navigator)){status.textContent="Location is not supported by this browser.";return;}
  status.textContent="Requesting GPS location…";
  navigator.geolocation.getCurrentPosition(
    pos=>{status.textContent=`GPS acquired · ±${Math.round(pos.coords.accuracy)} m accuracy. A course must be selected to calculate yardages.`;},
    err=>{status.textContent=err.message||"Unable to get your location. Check location permissions.";},
    {enableHighAccuracy:true,timeout:15000,maximumAge:5000}
  );
});
if("serviceWorker" in navigator && location.protocol!=="file:"){
  window.addEventListener("load",()=>navigator.serviceWorker.register("./service-worker.js").catch(err=>console.error("Service worker registration failed",err)));
}