export const WEATHER_VIEW_FILTERS=[{id:"all",label:"All"},{id:"topdown",label:"Top-Down"},{id:"front",label:"Front View"}],WEATHER_CATEGORIES=[{name:"Top-Down Battlemap",options:[{id:"td_rain",label:"\u{1F327}\uFE0F Rain (Top-Down)",short:"Rain (TD)",view:"topdown"},{id:"td_storm",label:"\u26C8\uFE0F Storm (Top-Down)",short:"Storm (TD)",view:"topdown"},{id:"td_hail",label:"\u{1F9CA} Hail (Top-Down)",short:"Hail (TD)",view:"topdown"},{id:"td_snow",label:"\u2744\uFE0F Snow (Top-Down)",short:"Snow (TD)",view:"topdown"},{id:"td_leaves",label:"\u{1F342} Leaves (Top-Down)",short:"Leaves (TD)",view:"topdown"},{id:"td_embers",label:"\u{1F525} Embers (Top-Down)",short:"Embers (TD)",view:"topdown"},{id:"td_clouds",label:"\u2601\uFE0F Cloud Shadows",short:"Clouds",view:"topdown"},{id:"td_canopy",label:"\u{1F33F} Canopy Light",short:"Canopy",view:"topdown"},{id:"td_caustics",label:"\u{1F4A7} Water Caustics",short:"Caustics",view:"topdown"},{id:"td_mist",label:"\u{1F32B}\uFE0F Ground Mist",short:"Ground Mist",view:"topdown"},{id:"td_swarm",label:"\u{1F987} Swarm (Insects/Bats)",short:"Swarm",view:"topdown"}]},{name:"Atmospheric & Storms",options:[{id:"rain",label:"\u{1F327}\uFE0F Rain (Drizzle to Downpour)",short:"Rain",view:"front"},{id:"storm",label:"\u26C8\uFE0F Thunderstorm (Rain & Lightning)",short:"Storm",view:"front"},{id:"snow",label:"\u2744\uFE0F Snow & Blizzard",short:"Snow",view:"front"},{id:"hail",label:"\u{1F9CA} Hailstorm & Ice Pellets",short:"Hail",view:"front"},{id:"fog",label:"\u{1F32B}\uFE0F Fog & Rolling Mist",short:"Fog",view:"universal"},{id:"sandstorm",label:"\u{1F3DC}\uFE0F Sandstorm & Dust Haze",short:"Sandstorm",view:"universal"}]},{name:"Nature & Wilderness",options:[{id:"sunlight",label:"\u2600\uFE0F Bright Sunlight & Sunbeams",short:"Sunlight",view:"front"},{id:"leaves",label:"\u{1F342} Autumn Leaves & Petals",short:"Leaves",view:"front"},{id:"fireflies",label:"\u{1F4A1} Night Fireflies & Will-o'-Wisps",short:"Fireflies",view:"universal"}]},{name:"Subterranean & Hazards",options:[{id:"spores",label:"\u{1F344} Underdark Fungal Spores",short:"Spores",view:"universal"},{id:"underwater",label:"\u{1FAE7} Underwater Bubbles & Spores",short:"Underwater",view:"universal"},{id:"embers",label:"\u{1F525} Floating Embers & Ash",short:"Embers",view:"front"},{id:"ash",label:"\u{1F30B} Volcanic Ashfall & Cinders",short:"Ashfall",view:"front"}]},{name:"Arcane & Planar",options:[{id:"arcane",label:"\u2728 Arcane Wisps & Leyline Motes",short:"Arcane",view:"universal"},{id:"aurora",label:"\u{1F30C} Aurora Borealis & Astral Ribbons",short:"Aurora",view:"front"},{id:"void",label:"\u{1F311} Void Tendrils & Shadowfell Gloom",short:"Void",view:"universal"}]}],WEATHER_PRESET_OPTIONS=WEATHER_CATEGORIES.flatMap(e=>e.options);export function getFilteredWeatherPresets(e="all",n=null){let r=WEATHER_PRESET_OPTIONS;if(e==="topdown"?r=WEATHER_PRESET_OPTIONS.filter(i=>i.view==="topdown"||i.view==="universal"):e==="front"&&(r=WEATHER_PRESET_OPTIONS.filter(i=>i.view==="front"||i.view==="universal")),n&&!r.some(i=>i.id===n)){const i=WEATHER_PRESET_OPTIONS.find(o=>o.id===n);if(i)return[i,...r]}return r}export function parseWeatherSettings(e={}){e||(e={});let n=[];Array.isArray(e.effects)?n=e.effects.map(i=>({...i,ambientWash:i.ambientWash!==!1})):e.preset&&e.preset!=="none"&&(n=[{id:"layer_0",preset:e.preset,intensity:typeof e.intensity=="number"?e.intensity:.7,speed:typeof e.speed=="number"?e.speed:1,direction:typeof e.direction=="number"?e.direction:65,zoom:typeof e.zoom=="number"?e.zoom:1,color:e.color||e.tint||"#ffffff",colorStrength:typeof e.colorStrength=="number"?e.colorStrength:typeof e.tintOpacity=="number"?e.tintOpacity:0,ambientWash:!0}]);const r=typeof e.saturation=="number"?e.saturation:100;return{effects:n,saturation:r}}export function emitWeatherUpdate(e,n={},r=!1){const{vtt:i=(typeof window<"u"?window.VTT:null)||{},getCurrentMapId:o=null,currentMapId:p=null,draftOnly:d=!1}=n,c=(typeof o=="function"?o():p)||null;if(!e.editingMapId||!i.campaignState?.maps?.[e.editingMapId])return;const t=i.campaignState.maps[e.editingMapId],u={effects:(e.currentEditingWeatherLayers||[]).map(g=>({...g})),saturation:e.currentEditingWeatherSaturation??100};c===e.editingMapId&&i.weatherEngine&&i.weatherEngine.setWeather(u),!(d||e.isDraft)&&(t.weather=u,e.weatherEmitTimer&&clearTimeout(e.weatherEmitTimer),r?i.socket&&i.socket.emit("map:edit",{mapId:e.editingMapId,updates:{weather:t.weather}}):e.weatherEmitTimer=setTimeout(()=>{i.socket&&i.socket.emit("map:edit",{mapId:e.editingMapId,updates:{weather:t.weather}})},100))}function W(e,n){return e.map(r=>{const i=r.view==="topdown"?" [Top-Down]":r.view==="front"?" [Front View]":"",o=r.id===n?"selected":"";return`<option value="${r.id}" ${o}>${r.label}${i}</option>`}).join("")}export function renderWeatherLayersUI(e,n={}){if(typeof document>"u")return;const r=e.currentEditingWeatherLayers||[],i=document.getElementById("edit-map-weather-layers-badge");i&&(i.textContent=`${r.length} / 3 Active`);const o=document.getElementById("btn-add-weather-layer"),p=document.getElementById("weather-layer-limit-note");o&&(o.disabled=r.length>=3),p&&(p.textContent=r.length>=3?"Max 3 layers reached":"Max 3 simultaneous layers");const d=document.getElementById("edit-map-weather-layers-list");if(!d)return;if(d.innerHTML="",r.length===0){d.innerHTML=`
            <div style="text-align: center; padding: 18px 12px; color: var(--color-text-muted); font-size: 0.82rem; background: rgba(0,0,0,0.18); border: 1px dashed rgba(255,255,255,0.08); border-radius: 6px;">
                <i class="fa-solid fa-cloud-sun text-gradient-gold" style="font-size: 1.5rem; display: block; margin-bottom: 6px; opacity: 0.7;"></i>
                No active weather effects on this map.<br>Click <strong>+ Add Weather Layer</strong> to add rain, mist, storm, embers, etc.
            </div>
        `;return}const c=e.layerViewFilters||(e.layerViewFilters={});r.forEach((t,u)=>{const g=t.id||`idx_${u}`,b=c[g]||"all",S=getFilteredWeatherPresets(b,t.preset),m=WEATHER_PRESET_OPTIONS.find(l=>l.id===t.preset)||WEATHER_PRESET_OPTIONS[0],a=document.createElement("div");a.className="weather-layer-card";const z=m.view==="topdown"?"Top-Down":m.view==="front"?"Front View":"Any View";a.innerHTML=`
            <div class="weather-layer-header">
                <div class="weather-layer-title">
                    <i class="fa-solid fa-chevron-down weather-layer-caret"></i>
                    <span>Layer ${u+1}: <strong class="layer-title-name">${m.label.split(" ")[0]} ${m.short||m.label.split(" ")[1]||""}</strong></span>
                    <span class="weather-view-badge">${z}</span>
                </div>
                <button type="button" class="btn btn-danger btn-xxs btn-delete-layer" title="Delete Weather Layer" style="padding: 2px 7px; font-size: 0.7rem;">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </div>
            <div class="weather-layer-body">
                <div class="form-group" style="margin-bottom: 0;">
                    <div class="weather-preset-toolbar">
                        <label style="font-size: 0.78rem; margin-bottom: 0;">Preset Type</label>
                        <div class="weather-view-filter-pills" role="group" aria-label="Filter weather by perspective">
                            ${WEATHER_VIEW_FILTERS.map(l=>`
                                <button type="button" class="weather-view-pill ${l.id===b?"active":""}" data-view="${l.id}" aria-pressed="${l.id===b?"true":"false"}">${l.label}</button>
                            `).join("")}
                        </div>
                    </div>
                    <select class="weather-preset-select" aria-label="Weather preset">
                        ${W(S,t.preset)}
                    </select>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <div class="form-group" style="flex: 1; min-width: 120px; margin-bottom: 0;">
                        <label style="font-size: 0.75rem; display: flex; justify-content: space-between;">
                            <span>Intensity:</span>
                            <span class="layer-intensity-val" style="color: var(--color-gold-light); font-weight: 600;">${Math.round(t.intensity*100)}%</span>
                        </label>
                        <input type="range" class="layer-intensity-input" min="0.1" max="1.0" step="0.05" value="${t.intensity}">
                    </div>
                    <div class="form-group" style="flex: 1; min-width: 120px; margin-bottom: 0;">
                        <label style="font-size: 0.75rem; display: flex; justify-content: space-between;">
                            <span>Speed:</span>
                            <span class="layer-speed-val" style="color: var(--color-gold-light); font-weight: 600;">${t.speed.toFixed(1)}x</span>
                        </label>
                        <input type="range" class="layer-speed-input" min="0.2" max="2.5" step="0.1" value="${t.speed}">
                    </div>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <div class="form-group" style="flex: 1; min-width: 120px; margin-bottom: 0;">
                        <label style="font-size: 0.75rem; display: flex; justify-content: space-between;">
                            <span>Particle Zoom:</span>
                            <span class="layer-zoom-val" style="color: var(--color-gold-light); font-weight: 600;">${t.zoom.toFixed(1)}x</span>
                        </label>
                        <input type="range" class="layer-zoom-input" min="0.5" max="3.0" step="0.1" value="${t.zoom}">
                    </div>
                    <div class="form-group" style="flex: 1; min-width: 120px; margin-bottom: 0;">
                        <label style="font-size: 0.75rem; display: flex; justify-content: space-between;">
                            <span>Wind Angle:</span>
                            <span class="layer-direction-val" style="color: var(--color-gold-light); font-weight: 600;">${t.direction}\xB0</span>
                        </label>
                        <input type="range" class="layer-direction-input" min="0" max="360" step="5" value="${t.direction}">
                    </div>
                </div>
                <div class="form-group" style="margin-bottom: 0;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                        <label style="font-size: 0.75rem; margin-bottom: 0;">
                            Color Tint & Strength: <span class="layer-color-val" style="color: var(--color-gold-light); font-weight: 600;">${Math.round(t.colorStrength*100)}%</span>
                        </label>
                        <label class="weather-checkbox-label" title="Enable or disable the atmospheric background wash for this weather layer">
                            <input type="checkbox" class="layer-ambient-wash-input" ${t.ambientWash!==!1?"checked":""}>
                            <span>Ambient Wash</span>
                        </label>
                    </div>
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <input type="color" class="layer-color-input" value="${t.color||"#ffffff"}" style="width: 34px; height: 26px; padding: 1px; border: 1px solid var(--color-gold-base); border-radius: 4px; cursor: pointer;">
                        <input type="range" class="layer-color-strength-input" min="0" max="1.0" step="0.05" value="${t.colorStrength||0}" style="flex: 1;">
                    </div>
                </div>
            </div>
        `;const A=a.querySelector(".weather-layer-header"),M=a.querySelector(".btn-delete-layer");A.addEventListener("click",l=>{l.target.closest(".btn-delete-layer")||a.classList.toggle("collapsed")}),M.addEventListener("click",l=>{l.stopPropagation(),r.splice(u,1),renderWeatherLayersUI(e,n),emitWeatherUpdate(e,n,!0)});const v=a.querySelector(".weather-preset-select");v&&v.addEventListener("change",l=>{l.stopPropagation();const y=v.value;if(!y)return;t.preset=y;const s=WEATHER_PRESET_OPTIONS.find(_=>_.id===y)||WEATHER_PRESET_OPTIONS[0],f=a.querySelector(".layer-title-name");f&&(f.textContent=`${s.label.split(" ")[0]} ${s.short||s.label.split(" ")[1]||""}`);const h=a.querySelector(".weather-view-badge");h&&(h.textContent=s.view==="topdown"?"Top-Down":s.view==="front"?"Front View":"Any View"),emitWeatherUpdate(e,n,!0)}),a.querySelectorAll(".weather-view-pill").forEach(l=>{l.addEventListener("click",y=>{y.stopPropagation();const s=l.dataset.view||"all";c[g]=s,a.querySelectorAll(".weather-view-pill").forEach(f=>{const h=(f.dataset.view||"all")===s;f.classList.toggle("active",h),f.setAttribute("aria-pressed",h?"true":"false")}),v&&(v.innerHTML=W(getFilteredWeatherPresets(s,t.preset),t.preset))})});const w=a.querySelector(".layer-intensity-input"),D=a.querySelector(".layer-intensity-val");w.addEventListener("input",()=>{t.intensity=parseFloat(w.value),D.textContent=`${Math.round(t.intensity*100)}%`,emitWeatherUpdate(e,n,!1)}),w.addEventListener("change",()=>emitWeatherUpdate(e,n,!0));const x=a.querySelector(".layer-speed-input"),C=a.querySelector(".layer-speed-val");x.addEventListener("input",()=>{t.speed=parseFloat(x.value),C.textContent=`${t.speed.toFixed(1)}x`,emitWeatherUpdate(e,n,!1)}),x.addEventListener("change",()=>emitWeatherUpdate(e,n,!0));const E=a.querySelector(".layer-zoom-input"),F=a.querySelector(".layer-zoom-val");E.addEventListener("input",()=>{t.zoom=parseFloat(E.value),F.textContent=`${t.zoom.toFixed(1)}x`,emitWeatherUpdate(e,n,!1)}),E.addEventListener("change",()=>emitWeatherUpdate(e,n,!0));const L=a.querySelector(".layer-direction-input"),V=a.querySelector(".layer-direction-val");L.addEventListener("input",()=>{t.direction=parseInt(L.value,10),V.textContent=`${t.direction}\xB0`,emitWeatherUpdate(e,n,!1)}),L.addEventListener("change",()=>emitWeatherUpdate(e,n,!0));const T=a.querySelector(".layer-ambient-wash-input");T&&T.addEventListener("change",()=>{t.ambientWash=T.checked,emitWeatherUpdate(e,n,!0)});const $=a.querySelector(".layer-color-input");$.addEventListener("input",()=>{t.color=$.value,emitWeatherUpdate(e,n,!1)}),$.addEventListener("change",()=>emitWeatherUpdate(e,n,!0));const I=a.querySelector(".layer-color-strength-input"),q=a.querySelector(".layer-color-val");I.addEventListener("input",()=>{t.colorStrength=parseFloat(I.value),q.textContent=`${Math.round(t.colorStrength*100)}%`,emitWeatherUpdate(e,n,!1)}),I.addEventListener("change",()=>emitWeatherUpdate(e,n,!0)),d.appendChild(a)})}export function setupWeatherControls(e,n={}){if(typeof document>"u")return;const r=document.getElementById("btn-add-weather-layer");r&&r.addEventListener("click",()=>{const o=e.currentEditingWeatherLayers||(e.currentEditingWeatherLayers=[]);if(o.length>=3)return;const p=o.map(c=>c.preset),d=WEATHER_PRESET_OPTIONS.find(c=>!p.includes(c.id))?.id||"rain";o.push({id:`layer_${Date.now()}`,preset:d,intensity:.7,speed:1,direction:65,zoom:1,color:"#ffffff",colorStrength:0,ambientWash:!0}),renderWeatherLayersUI(e,n),emitWeatherUpdate(e,n,!0)});const i=document.getElementById("edit-map-weather-saturation");i&&(i.addEventListener("input",()=>{e.currentEditingWeatherSaturation=parseInt(i.value,10);const o=document.getElementById("edit-map-weather-sat-val");o&&(o.textContent=`${e.currentEditingWeatherSaturation}%`),emitWeatherUpdate(e,n,!1)}),i.addEventListener("change",()=>emitWeatherUpdate(e,n,!0)))}
