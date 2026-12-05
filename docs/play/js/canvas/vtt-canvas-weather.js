export const WEATHER_VIEW_FILTERS=[{id:"all",label:"All"},{id:"topdown",label:"Top-Down"},{id:"front",label:"Front View"}],WEATHER_CATEGORIES=[{name:"Top-Down Battlemap",options:[{id:"td_rain",label:"\u{1F327}\uFE0F Rain (Top-Down)",short:"Rain (TD)",view:"topdown"},{id:"td_storm",label:"\u26C8\uFE0F Storm (Top-Down)",short:"Storm (TD)",view:"topdown"},{id:"td_hail",label:"\u{1F9CA} Hail (Top-Down)",short:"Hail (TD)",view:"topdown"},{id:"td_snow",label:"\u2744\uFE0F Snow (Top-Down)",short:"Snow (TD)",view:"topdown"},{id:"td_leaves",label:"\u{1F342} Leaves (Top-Down)",short:"Leaves (TD)",view:"topdown"},{id:"td_embers",label:"\u{1F525} Embers (Top-Down)",short:"Embers (TD)",view:"topdown"},{id:"td_clouds",label:"\u2601\uFE0F Cloud Shadows",short:"Clouds",view:"topdown"},{id:"td_canopy",label:"\u{1F33F} Canopy Light",short:"Canopy",view:"topdown"},{id:"td_caustics",label:"\u{1F4A7} Water Caustics",short:"Caustics",view:"topdown"},{id:"td_mist",label:"\u{1F32B}\uFE0F Ground Mist",short:"Ground Mist",view:"topdown"},{id:"td_swarm",label:"\u{1F987} Swarm (Insects/Bats)",short:"Swarm",view:"topdown"}]},{name:"Atmospheric & Storms",options:[{id:"rain",label:"\u{1F327}\uFE0F Rain (Drizzle to Downpour)",short:"Rain",view:"front"},{id:"storm",label:"\u26C8\uFE0F Thunderstorm (Rain & Lightning)",short:"Storm",view:"front"},{id:"snow",label:"\u2744\uFE0F Snow & Blizzard",short:"Snow",view:"front"},{id:"hail",label:"\u{1F9CA} Hailstorm & Ice Pellets",short:"Hail",view:"front"},{id:"fog",label:"\u{1F32B}\uFE0F Fog & Rolling Mist",short:"Fog",view:"universal"},{id:"sandstorm",label:"\u{1F3DC}\uFE0F Sandstorm & Dust Haze",short:"Sandstorm",view:"universal"}]},{name:"Nature & Wilderness",options:[{id:"sunlight",label:"\u2600\uFE0F Bright Sunlight & Sunbeams",short:"Sunlight",view:"front"},{id:"leaves",label:"\u{1F342} Autumn Leaves & Petals",short:"Leaves",view:"front"},{id:"fireflies",label:"\u{1F4A1} Night Fireflies & Will-o'-Wisps",short:"Fireflies",view:"universal"}]},{name:"Subterranean & Hazards",options:[{id:"spores",label:"\u{1F344} Underdark Fungal Spores",short:"Spores",view:"universal"},{id:"underwater",label:"\u{1FAE7} Underwater Bubbles & Spores",short:"Underwater",view:"universal"},{id:"embers",label:"\u{1F525} Floating Embers & Ash",short:"Embers",view:"front"},{id:"ash",label:"\u{1F30B} Volcanic Ashfall & Cinders",short:"Ashfall",view:"front"}]},{name:"Arcane & Planar",options:[{id:"arcane",label:"\u2728 Arcane Wisps & Leyline Motes",short:"Arcane",view:"universal"},{id:"aurora",label:"\u{1F30C} Aurora Borealis & Astral Ribbons",short:"Aurora",view:"front"},{id:"void",label:"\u{1F311} Void Tendrils & Shadowfell Gloom",short:"Void",view:"universal"}]}],WEATHER_PRESET_OPTIONS=WEATHER_CATEGORIES.flatMap(e=>e.options);export function getFilteredWeatherPresets(e="all",t=null){let r=WEATHER_PRESET_OPTIONS;if(e==="topdown"?r=WEATHER_PRESET_OPTIONS.filter(i=>i.view==="topdown"||i.view==="universal"):e==="front"&&(r=WEATHER_PRESET_OPTIONS.filter(i=>i.view==="front"||i.view==="universal")),t&&!r.some(i=>i.id===t)){const i=WEATHER_PRESET_OPTIONS.find(l=>l.id===t);if(i)return[i,...r]}return r}export function parseWeatherSettings(e={}){e||(e={});let t=[];Array.isArray(e.effects)?t=e.effects.map(i=>({...i,ambientWash:i.ambientWash!==!1})):e.preset&&e.preset!=="none"&&(t=[{id:"layer_0",preset:e.preset,intensity:typeof e.intensity=="number"?e.intensity:.7,speed:typeof e.speed=="number"?e.speed:1,direction:typeof e.direction=="number"?e.direction:65,zoom:typeof e.zoom=="number"?e.zoom:1,color:e.color||e.tint||"#ffffff",colorStrength:typeof e.colorStrength=="number"?e.colorStrength:typeof e.tintOpacity=="number"?e.tintOpacity:0,ambientWash:!0}]);const r=typeof e.saturation=="number"?e.saturation:100;return{effects:t,saturation:r}}export function emitWeatherUpdate(e,t={},r=!1){const{vtt:i=(typeof window<"u"?window.VTT:null)||{},currentMapId:l=null,draftOnly:d=!1}=t;if(!e.editingMapId||!i.campaignState?.maps?.[e.editingMapId])return;const o=i.campaignState.maps[e.editingMapId],c={effects:(e.currentEditingWeatherLayers||[]).map(n=>({...n})),saturation:e.currentEditingWeatherSaturation??100};l===e.editingMapId&&i.weatherEngine&&i.weatherEngine.setWeather(c),!(d||e.isDraft)&&(o.weather=c,e.weatherEmitTimer&&clearTimeout(e.weatherEmitTimer),r?i.socket&&i.socket.emit("map:edit",{mapId:e.editingMapId,updates:{weather:o.weather}}):e.weatherEmitTimer=setTimeout(()=>{i.socket&&i.socket.emit("map:edit",{mapId:e.editingMapId,updates:{weather:o.weather}})},100))}function D(e,t){return e.map(r=>{const i=r.label.split(" ")[0],l=r.short||r.label.split(" ").slice(1).join(" "),d=r.view==="topdown"?"TD":r.view==="front"?"FV":"";return`<button type="button" class="weather-preset-tile ${r.id===t?"active":""}" data-preset="${r.id}" aria-pressed="${r.id===t?"true":"false"}" title="${r.label}">
                <span class="weather-preset-tile-icon">${i}</span>
                <span class="weather-preset-tile-name">${l}</span>
                ${d?`<span class="weather-preset-tile-tag">${d}</span>`:""}
            </button>`}).join("")}export function renderWeatherLayersUI(e,t={}){if(typeof document>"u")return;const r=e.currentEditingWeatherLayers||[],i=document.getElementById("edit-map-weather-layers-badge");i&&(i.textContent=`${r.length} / 3 Active`);const l=document.getElementById("btn-add-weather-layer"),d=document.getElementById("weather-layer-limit-note");l&&(l.disabled=r.length>=3),d&&(d.textContent=r.length>=3?"Max 3 layers reached":"Max 3 simultaneous layers");const o=document.getElementById("edit-map-weather-layers-list");if(!o)return;if(o.innerHTML="",r.length===0){o.innerHTML=`
            <div style="text-align: center; padding: 18px 12px; color: var(--color-text-muted); font-size: 0.82rem; background: rgba(0,0,0,0.18); border: 1px dashed rgba(255,255,255,0.08); border-radius: 6px;">
                <i class="fa-solid fa-cloud-sun text-gradient-gold" style="font-size: 1.5rem; display: block; margin-bottom: 6px; opacity: 0.7;"></i>
                No active weather effects on this map.<br>Click <strong>+ Add Weather Layer</strong> to add rain, mist, storm, embers, etc.
            </div>
        `;return}const c=e.layerViewFilters||(e.layerViewFilters={});r.forEach((n,y)=>{const W=n.id||`idx_${y}`,g=c[W]||"all",M=getFilteredWeatherPresets(g,n.preset),f=WEATHER_PRESET_OPTIONS.find(s=>s.id===n.preset)||WEATHER_PRESET_OPTIONS[0],a=document.createElement("div");a.className="weather-layer-card";const F=f.view==="topdown"?"Top-Down":f.view==="front"?"Front View":"Any View";a.innerHTML=`
            <div class="weather-layer-header">
                <div class="weather-layer-title">
                    <i class="fa-solid fa-chevron-down weather-layer-caret"></i>
                    <span>Layer ${y+1}: <strong class="layer-title-name">${f.label.split(" ")[0]} ${f.short||f.label.split(" ")[1]||""}</strong></span>
                    <span class="weather-view-badge">${F}</span>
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
                            ${WEATHER_VIEW_FILTERS.map(s=>`
                                <button type="button" class="weather-view-pill ${s.id===g?"active":""}" data-view="${s.id}" aria-pressed="${s.id===g?"true":"false"}">${s.label}</button>
                            `).join("")}
                        </div>
                    </div>
                    <div class="weather-preset-grid">
                        ${D(M,n.preset)}
                    </div>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <div class="form-group" style="flex: 1; min-width: 120px; margin-bottom: 0;">
                        <label style="font-size: 0.75rem; display: flex; justify-content: space-between;">
                            <span>Intensity:</span>
                            <span class="layer-intensity-val" style="color: var(--color-gold-light); font-weight: 600;">${Math.round(n.intensity*100)}%</span>
                        </label>
                        <input type="range" class="layer-intensity-input" min="0.1" max="1.0" step="0.05" value="${n.intensity}">
                    </div>
                    <div class="form-group" style="flex: 1; min-width: 120px; margin-bottom: 0;">
                        <label style="font-size: 0.75rem; display: flex; justify-content: space-between;">
                            <span>Speed:</span>
                            <span class="layer-speed-val" style="color: var(--color-gold-light); font-weight: 600;">${n.speed.toFixed(1)}x</span>
                        </label>
                        <input type="range" class="layer-speed-input" min="0.2" max="2.5" step="0.1" value="${n.speed}">
                    </div>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <div class="form-group" style="flex: 1; min-width: 120px; margin-bottom: 0;">
                        <label style="font-size: 0.75rem; display: flex; justify-content: space-between;">
                            <span>Particle Zoom:</span>
                            <span class="layer-zoom-val" style="color: var(--color-gold-light); font-weight: 600;">${n.zoom.toFixed(1)}x</span>
                        </label>
                        <input type="range" class="layer-zoom-input" min="0.5" max="3.0" step="0.1" value="${n.zoom}">
                    </div>
                    <div class="form-group" style="flex: 1; min-width: 120px; margin-bottom: 0;">
                        <label style="font-size: 0.75rem; display: flex; justify-content: space-between;">
                            <span>Wind Angle:</span>
                            <span class="layer-direction-val" style="color: var(--color-gold-light); font-weight: 600;">${n.direction}\xB0</span>
                        </label>
                        <input type="range" class="layer-direction-input" min="0" max="360" step="5" value="${n.direction}">
                    </div>
                </div>
                <div class="form-group" style="margin-bottom: 0;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                        <label style="font-size: 0.75rem; margin-bottom: 0;">
                            Color Tint & Strength: <span class="layer-color-val" style="color: var(--color-gold-light); font-weight: 600;">${Math.round(n.colorStrength*100)}%</span>
                        </label>
                        <label class="weather-checkbox-label" title="Enable or disable the atmospheric background wash for this weather layer">
                            <input type="checkbox" class="layer-ambient-wash-input" ${n.ambientWash!==!1?"checked":""}>
                            <span>Ambient Wash</span>
                        </label>
                    </div>
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <input type="color" class="layer-color-input" value="${n.color||"#ffffff"}" style="width: 34px; height: 26px; padding: 1px; border: 1px solid var(--color-gold-base); border-radius: 4px; cursor: pointer;">
                        <input type="range" class="layer-color-strength-input" min="0" max="1.0" step="0.05" value="${n.colorStrength||0}" style="flex: 1;">
                    </div>
                </div>
            </div>
        `;const C=a.querySelector(".weather-layer-header"),q=a.querySelector(".btn-delete-layer");C.addEventListener("click",s=>{s.target.closest(".btn-delete-layer")||a.classList.toggle("collapsed")}),q.addEventListener("click",s=>{s.stopPropagation(),r.splice(y,1),renderWeatherLayersUI(e,t),emitWeatherUpdate(e,t,!0)});const m=a.querySelector(".weather-preset-grid");function I(){m&&m.querySelectorAll(".weather-preset-tile").forEach(s=>{s.addEventListener("click",A=>{A.stopPropagation();const u=s.dataset.preset;if(!u)return;n.preset=u;const p=WEATHER_PRESET_OPTIONS.find(h=>h.id===u)||WEATHER_PRESET_OPTIONS[0],v=a.querySelector(".layer-title-name");v&&(v.textContent=`${p.label.split(" ")[0]} ${p.short||p.label.split(" ")[1]||""}`);const S=a.querySelector(".weather-view-badge");S&&(S.textContent=p.view==="topdown"?"Top-Down":p.view==="front"?"Front View":"Any View"),m.querySelectorAll(".weather-preset-tile").forEach(h=>{const z=h.dataset.preset===u;h.classList.toggle("active",z),h.setAttribute("aria-pressed",z?"true":"false")}),emitWeatherUpdate(e,t,!0)})})}I(),a.querySelectorAll(".weather-view-pill").forEach(s=>{s.addEventListener("click",A=>{A.stopPropagation();const u=s.dataset.view||"all";c[W]=u,a.querySelectorAll(".weather-view-pill").forEach(p=>{const v=(p.dataset.view||"all")===u;p.classList.toggle("active",v),p.setAttribute("aria-pressed",v?"true":"false")}),m&&(m.innerHTML=D(getFilteredWeatherPresets(u,n.preset),n.preset),I())})});const b=a.querySelector(".layer-intensity-input"),V=a.querySelector(".layer-intensity-val");b.addEventListener("input",()=>{n.intensity=parseFloat(b.value),V.textContent=`${Math.round(n.intensity*100)}%`,emitWeatherUpdate(e,t,!1)}),b.addEventListener("change",()=>emitWeatherUpdate(e,t,!0));const w=a.querySelector(".layer-speed-input"),k=a.querySelector(".layer-speed-val");w.addEventListener("input",()=>{n.speed=parseFloat(w.value),k.textContent=`${n.speed.toFixed(1)}x`,emitWeatherUpdate(e,t,!1)}),w.addEventListener("change",()=>emitWeatherUpdate(e,t,!0));const x=a.querySelector(".layer-zoom-input"),_=a.querySelector(".layer-zoom-val");x.addEventListener("input",()=>{n.zoom=parseFloat(x.value),_.textContent=`${n.zoom.toFixed(1)}x`,emitWeatherUpdate(e,t,!1)}),x.addEventListener("change",()=>emitWeatherUpdate(e,t,!0));const E=a.querySelector(".layer-direction-input"),B=a.querySelector(".layer-direction-val");E.addEventListener("input",()=>{n.direction=parseInt(E.value,10),B.textContent=`${n.direction}\xB0`,emitWeatherUpdate(e,t,!1)}),E.addEventListener("change",()=>emitWeatherUpdate(e,t,!0));const L=a.querySelector(".layer-ambient-wash-input");L&&L.addEventListener("change",()=>{n.ambientWash=L.checked,emitWeatherUpdate(e,t,!0)});const T=a.querySelector(".layer-color-input");T.addEventListener("input",()=>{n.color=T.value,emitWeatherUpdate(e,t,!1)}),T.addEventListener("change",()=>emitWeatherUpdate(e,t,!0));const $=a.querySelector(".layer-color-strength-input"),H=a.querySelector(".layer-color-val");$.addEventListener("input",()=>{n.colorStrength=parseFloat($.value),H.textContent=`${Math.round(n.colorStrength*100)}%`,emitWeatherUpdate(e,t,!1)}),$.addEventListener("change",()=>emitWeatherUpdate(e,t,!0)),o.appendChild(a)})}export function setupWeatherControls(e,t={}){if(typeof document>"u")return;const r=document.getElementById("btn-add-weather-layer");r&&r.addEventListener("click",()=>{const l=e.currentEditingWeatherLayers||(e.currentEditingWeatherLayers=[]);if(l.length>=3)return;const d=l.map(c=>c.preset),o=WEATHER_PRESET_OPTIONS.find(c=>!d.includes(c.id))?.id||"rain";l.push({id:`layer_${Date.now()}`,preset:o,intensity:.7,speed:1,direction:65,zoom:1,color:"#ffffff",colorStrength:0,ambientWash:!0}),renderWeatherLayersUI(e,t),emitWeatherUpdate(e,t,!0)});const i=document.getElementById("edit-map-weather-saturation");i&&(i.addEventListener("input",()=>{e.currentEditingWeatherSaturation=parseInt(i.value,10);const l=document.getElementById("edit-map-weather-sat-val");l&&(l.textContent=`${e.currentEditingWeatherSaturation}%`),emitWeatherUpdate(e,t,!1)}),i.addEventListener("change",()=>emitWeatherUpdate(e,t,!0)))}
