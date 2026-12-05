import{escapeHtml as u,getSafeVttUrl as Z,resolveMonsterTokenUrl as me}from"../vtt-utils.js?v=mxamal4y";export function getCreatureTokenUrl(i){if(!i)return"favicon.svg";if(i.tokenImg)return i.tokenImg;if(i.tokenUrl)return i.tokenUrl;if(i.imgUrl)return i.imgUrl;if(typeof Renderer<"u"&&Renderer.monster&&Renderer.monster.getTokenUrl)try{const l=Renderer.monster.getTokenUrl(i);if(l)return l}catch{}if(i.hasToken||i.source||i.name){const l=me(i);if(l)return l}return typeof window<"u"&&window.VTT?.generateArcaneToken?window.VTT.generateArcaneToken(i.name||"Creature","monster"):"favicon.svg"}export function parseCrToNumeric(i){if(i==null)return 0;typeof i=="object"&&(i=i.cr);const l=String(i).trim();if(l==="1/8")return .125;if(l==="1/4")return .25;if(l==="1/2")return .5;const p=parseFloat(l);return isNaN(p)?0:p}export function formatCrDisplay(i){return i==null?"0":String(typeof i=="object"?i.cr||"0":i)}export function formatAbilityModifier(i){const l=typeof i=="number"?i:parseInt(i,10);if(isNaN(l))return"+0";const p=Math.floor((l-10)/2);return p>=0?`+${p}`:`${p}`}let $=null;export async function loadBestiaryCatalog(i=null){if(i&&Array.isArray(i)&&i.length>0)return i;if($&&$.length>0)return $;if(typeof window<"u"&&window.VTT?.bestiaryCatalog&&Array.isArray(window.VTT.bestiaryCatalog))return $=window.VTT.bestiaryCatalog,$;try{let l=await fetch("/api/bestiary/catalog");if(l.ok||(l=await fetch("/data/bestiary-catalog.json")),l.ok){const p=await l.json();if(Array.isArray(p))return $=p,typeof window<"u"&&window.VTT&&(window.VTT.bestiaryCatalog=p),p}}catch(l){console.warn("[creature-selector-modal] Catalog fetch error:",l)}return[]}export async function openCreatureSelectorModal(i={}){const{title:l="Select Creature Template",confirmLabel:p="Select Creature",confirmIcon:q="fa-check",onSelect:H=null,initialFilter:y={},catalog:ee=null}=i,B=await loadBestiaryCatalog(ee),F=new Set,U=new Set,V=new Set,te=new Set,P=new Set;B.forEach(e=>{e.type&&F.add(e.type),e.source&&U.add(e.source),e.size&&V.add(e.size),e.alignment&&te.add(e.alignment),Array.isArray(e.environment)&&e.environment.forEach(n=>P.add(n))});const t={searchQuery:"",sortCol:"name",sortDir:"asc",crMin:y.crMin!==void 0?y.crMin:-1,crMax:y.crMax!==void 0?y.crMax:999,type:y.type||"",sources:new Set(y.sources||[]),sizes:new Set(y.sizes||[]),alignments:new Set(y.alignments||[]),environments:new Set(y.environments||[]),isAdvancedDrawerOpen:!1,filtered:[],selectedMonster:null,fullMonster:null,renderedCount:0,batchSize:50},C=document.createElement("div");C.className="vtt-sheet-submodal-overlay creature-selector-overlay",C.style.cssText="position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.7); backdrop-filter:blur(3px); z-index:3100; display:flex; align-items:center; justify-content:center;";const c=document.createElement("div");c.className="vtt-sheet-submodal glassmorphism creature-selector-modal",c.style.zIndex="3110",c.innerHTML=`
        <div class="creature-selector-header">
            <h3 class="creature-selector-title">
                <i class="fa-solid ${q||"fa-paw"}"></i>
                <span>${l}</span>
            </h3>
            <button id="csm-close-btn" class="btn btn-icon btn-secondary" title="Close" aria-label="Close creature selector"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
        </div>

        <div class="creature-selector-container">
            <!-- Left Pane: Search, Sort & Results List -->
            <div class="creature-selector-list-pane">
                <div class="creature-selector-search-box">
                    <div style="position:relative; flex:1;">
                        <input type="text" id="csm-search-input" class="vtt-input" aria-label="Search creatures" placeholder="Search creatures by name, type, source..." autofocus autocomplete="off">
                        <button id="csm-search-clear" type="button" title="Clear search" aria-label="Clear creature search" style="display:none;" class="csm-input-clear-btn"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
                    </div>
                    <button id="csm-filter-toggle" class="btn btn-secondary btn-sm" title="Advanced Filters">
                        <i class="fa-solid fa-filter"></i>
                        <span>Filters</span>
                        <span id="csm-filter-badge" class="csm-badge" style="display:none;">0</span>
                    </button>
                </div>

                <!-- Quick Filter Toolbar -->
                <div class="creature-selector-quick-filters">
                    <div class="csm-filter-group">
                        <label for="csm-cr-min">CR Min</label>
                        <select id="csm-cr-min" class="vtt-select">
                            <option value="">Any</option>
                            <option value="0">0</option>
                            <option value="1/8">1/8</option>
                            <option value="1/4">1/4</option>
                            <option value="1/2">1/2</option>
                            ${[...Array(30).keys()].map(e=>`<option value="${e+1}">${e+1}</option>`).join("")}
                        </select>
                    </div>
                    <div class="csm-filter-group">
                        <label for="csm-cr-max">CR Max</label>
                        <select id="csm-cr-max" class="vtt-select">
                            <option value="">Any</option>
                            <option value="0">0</option>
                            <option value="1/8">1/8</option>
                            <option value="1/4">1/4</option>
                            <option value="1/2">1/2</option>
                            ${[...Array(30).keys()].map(e=>`<option value="${e+1}">${e+1}</option>`).join("")}
                        </select>
                    </div>
                    <div class="csm-filter-group" style="flex:1;">
                        <label for="csm-type-sel">Type</label>
                        <select id="csm-type-sel" class="vtt-select">
                            <option value="">All Types</option>
                            ${Array.from(F).sort().map(e=>`<option value="${e}">${e.replace(/\b\w/g,n=>n.toUpperCase())}</option>`).join("")}
                        </select>
                    </div>
                </div>

                <!-- Advanced Filter Collapsible Drawer -->
                <div id="csm-advanced-drawer" class="creature-selector-advanced-drawer" style="display:none;">
                    <div class="csm-drawer-section">
                        <div class="csm-drawer-heading">Sourcebooks</div>
                        <div id="csm-sources-list" class="csm-checkbox-grid"></div>
                    </div>
                    <div class="csm-drawer-section">
                        <div class="csm-drawer-heading">Size Category</div>
                        <div id="csm-sizes-list" class="csm-checkbox-grid"></div>
                    </div>
                    <div class="csm-drawer-section">
                        <div class="csm-drawer-heading">Environment</div>
                        <div id="csm-environments-list" class="csm-checkbox-grid"></div>
                    </div>
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
                        <button id="csm-reset-filters" class="btn btn-xs btn-secondary"><i class="fa-solid fa-rotate-left"></i> Reset All</button>
                        <span id="csm-filter-count-label" style="font-size:0.75rem; color:var(--color-text-muted);"></span>
                    </div>
                </div>

                <!-- Sortable Table Header -->
                <div class="creature-selector-table-header" id="csm-table-header">
                    <div class="csm-th csm-th-name sorted" data-sort="name" title="Sort by Name">
                        <span>Name</span>
                        <i class="fa-solid fa-arrow-down-a-z csm-sort-icon"></i>
                    </div>
                    <div class="csm-th csm-th-cr" data-sort="crNumeric" title="Sort by Challenge Rating">
                        <span>CR</span>
                        <i class="fa-solid fa-sort csm-sort-icon"></i>
                    </div>
                    <div class="csm-th csm-th-type" data-sort="type" title="Sort by Creature Type">
                        <span>Type</span>
                        <i class="fa-solid fa-sort csm-sort-icon"></i>
                    </div>
                    <div class="csm-th csm-th-source" data-sort="source" title="Sort by Source">
                        <span>Source</span>
                        <i class="fa-solid fa-sort csm-sort-icon"></i>
                    </div>
                </div>

                <!-- Scrollable Table Results -->
                <div id="csm-results-list" class="creature-selector-results-list scroll-styled"></div>

                <div class="creature-selector-status-bar">
                    <span id="csm-results-count">Loading creatures...</span>
                </div>
            </div>

            <!-- Right Pane: Live Statblock & Token Preview -->
            <div class="creature-selector-preview-pane" id="csm-preview-pane">
                <div class="csm-preview-mobile-header">
                    <button id="csm-back-to-list-btn" class="btn btn-secondary btn-sm">
                        <i class="fa-solid fa-arrow-left"></i> Back to Results
                    </button>
                </div>
                <div id="csm-preview-body" class="csm-preview-body scroll-styled">
                    <div class="csm-preview-empty-state">
                        <i class="fa-solid fa-dragon csm-empty-icon"></i>
                        <div style="font-weight:600; font-size:1rem; color:var(--color-text-primary);">Select a Creature to Preview</div>
                        <div style="font-size:0.8rem; color:var(--color-text-muted); margin-top:4px;">Choose any creature from the list to view its complete statblock, token art, traits, and actions.</div>
                    </div>
                </div>
                <div class="csm-preview-footer" id="csm-preview-footer" style="display:none;">
                    <div id="csm-preview-footer-name" class="csm-footer-creature-info"></div>
                    <button id="csm-confirm-btn" class="btn btn-primary btn-sm">
                        <i class="fa-solid ${q||"fa-check"}"></i>
                        <span>${p}</span>
                    </button>
                </div>
            </div>
        </div>
    `,document.body.appendChild(C),document.body.appendChild(c);const T=c.querySelector("#csm-search-input"),L=c.querySelector("#csm-search-clear"),x=c.querySelector("#csm-filter-toggle"),M=c.querySelector("#csm-filter-badge"),se=c.querySelector("#csm-advanced-drawer"),I=c.querySelector("#csm-cr-min"),Q=c.querySelector("#csm-cr-max"),O=c.querySelector("#csm-type-sel"),re=c.querySelector("#csm-reset-filters"),G=c.querySelector("#csm-table-header"),b=c.querySelector("#csm-results-list"),W=c.querySelector("#csm-results-count"),z=c.querySelector("#csm-preview-body"),E=c.querySelector("#csm-preview-footer"),X=c.querySelector("#csm-preview-footer-name"),ae=c.querySelector("#csm-confirm-btn"),ie=c.querySelector("#csm-back-to-list-btn"),ne=c.querySelector("#csm-close-btn");function N(e,n,s){const r=c.querySelector(`#${e}`);r&&(r.innerHTML="",Array.from(n).sort().forEach(a=>{if(!a)return;const o=document.createElement("label");o.className="csm-checkbox-label";const d=document.createElement("input");d.type="checkbox",d.value=a,d.checked=s.has(a),d.addEventListener("change",()=>{d.checked?s.add(a):s.delete(a),g()}),o.appendChild(d),o.appendChild(document.createTextNode(String(a))),r.appendChild(o)}))}N("csm-sources-list",U,t.sources),N("csm-sizes-list",V,t.sizes),N("csm-environments-list",P,t.environments);function ce(){const e=t.searchQuery.toLowerCase().trim();t.filtered=B.filter(s=>{if(e){const a=s.name&&s.name.toLowerCase().includes(e),o=(s.type||"").toLowerCase().includes(e)||(s.subtype||"").toLowerCase().includes(e),d=(s.source||"").toLowerCase().includes(e),v=s.cr?(typeof s.cr=="object"?String(s.cr.cr):String(s.cr)).toLowerCase():"0",w=v===e||`cr ${v}`.includes(e);if(!a&&!o&&!d&&!w)return!1}const r=s.crNumeric!==void 0?s.crNumeric:parseCrToNumeric(s.cr);if(t.crMin!==-1&&r<t.crMin||t.crMax!==999&&r>t.crMax)return!1;if(t.type){const a=(s.type||"").toLowerCase(),o=(s.subtype||"").toLowerCase();if(a!==t.type.toLowerCase()&&o!==t.type.toLowerCase())return!1}return!(t.sources.size>0&&!t.sources.has(s.source)||t.sizes.size>0&&!t.sizes.has(s.size)||t.environments.size>0&&!(Array.isArray(s.environment)?s.environment:[]).some(d=>t.environments.has(d)))}),t.filtered.sort((s,r)=>{if(t.sortCol==="name"){const a=(s.name||"").localeCompare(r.name||"");return t.sortDir==="asc"?a:-a}else if(t.sortCol==="crNumeric"){const a=s.crNumeric!==void 0?s.crNumeric:parseCrToNumeric(s.cr),o=r.crNumeric!==void 0?r.crNumeric:parseCrToNumeric(r.cr),d=t.sortDir==="asc"?a-o:o-a;return d!==0?d:(s.name||"").localeCompare(r.name||"")}else if(t.sortCol==="type"){const a=s.type||s.subtype||"",o=r.type||r.subtype||"",d=t.sortDir==="asc"?a.localeCompare(o):o.localeCompare(a);return d!==0?d:(s.name||"").localeCompare(r.name||"")}else if(t.sortCol==="source"){const a=s.source||"",o=r.source||"",d=t.sortDir==="asc"?a.localeCompare(o):o.localeCompare(a);return d!==0?d:(s.name||"").localeCompare(r.name||"")}return 0});let n=0;(t.crMin!==-1||t.crMax!==999)&&n++,t.type&&n++,n+=t.sources.size+t.sizes.size+t.environments.size,n>0?(M.textContent=n,M.style.display="inline-flex",x.classList.add("btn-primary"),x.classList.remove("btn-secondary")):(M.style.display="none",x.classList.remove("btn-primary"),x.classList.add("btn-secondary"))}function _(e=!0){if(e&&(b.innerHTML="",t.renderedCount=0,b.scrollTop=0),t.filtered.length===0){b.innerHTML=`
                <div style="padding:24px; text-align:center; color:var(--color-text-muted);">
                    <i class="fa-solid fa-ghost" style="font-size:1.8rem; margin-bottom:8px; opacity:0.4;"></i>
                    <div>No creatures found matching your criteria.</div>
                </div>
            `,W.textContent="0 creatures";return}const n=t.filtered.slice(t.renderedCount,t.renderedCount+t.batchSize),s=document.createDocumentFragment();n.forEach(r=>{const a=document.createElement("div"),o=t.selectedMonster&&t.selectedMonster.id===r.id&&t.selectedMonster.name===r.name;a.className=`csm-row ${o?"active-row":""}`,a.dataset.id=r.id||r.name,a.setAttribute("role","button"),a.setAttribute("tabindex","0");const d=formatCrDisplay(r.cr),v=r.type||r.subtype||"\u2014",w=r.hasSpellcasting?'<span style="color:var(--color-gold-base); margin-left:4px;" title="Spellcaster"><i class="fa-solid fa-wand-magic-sparkles"></i></span>':"";a.innerHTML=`
                <div class="csm-col-name" title="${r.name}">
                    <span class="csm-col-name-text">${r.name}</span>${w}
                </div>
                <div class="csm-col-cr"><span class="csm-cr-pill">CR ${d}</span></div>
                <div class="csm-col-type" title="${v}">${v}</div>
                <div class="csm-col-source"><span class="csm-source-badge">${r.source||"SRD"}</span></div>
            `,a.addEventListener("click",()=>{D(r)}),a.addEventListener("keydown",S=>{(S.key==="Enter"||S.key===" ")&&(S.preventDefault(),D(r))}),s.appendChild(a)}),b.appendChild(s),t.renderedCount+=n.length,W.textContent=`Showing ${Math.min(t.renderedCount,t.filtered.length)} of ${t.filtered.length} creatures`}function g(){ce(),_(!0),t.filtered.length>0?t.selectedMonster&&t.filtered.some(n=>n.name===t.selectedMonster.name&&n.source===t.selectedMonster.source)||D(t.filtered[0],!1):oe()}b.addEventListener("scroll",()=>{if(t.renderedCount<t.filtered.length){const{scrollTop:e,scrollHeight:n,clientHeight:s}=b;e+s>=n-60&&_(!1)}});async function D(e,n=!0){t.selectedMonster=e,b.querySelectorAll(".csm-row").forEach(r=>{const a=r.dataset.id===(e.id||e.name);r.classList.toggle("active-row",a)}),n&&c.classList.add("csm-mobile-preview-active"),le(e);let s=e;if(typeof window<"u"&&window.fetchFullCreature)try{const r=await window.fetchFullCreature(e.source,e.id||e.name);r&&(s=r)}catch(r){console.warn("[creature-selector-modal] Full creature hydration fallback:",r)}t.fullMonster=s,de(s)}function oe(){z.innerHTML=`
            <div class="csm-preview-empty-state">
                <i class="fa-solid fa-dragon csm-empty-icon"></i>
                <div style="font-weight:600; font-size:1rem; color:var(--color-text-primary);">No Creature Selected</div>
                <div style="font-size:0.8rem; color:var(--color-text-muted); margin-top:4px;">Adjust your search or filter settings to view creatures.</div>
            </div>
        `,E.style.display="none"}function le(e){const n=u(Z(getCreatureTokenUrl(e))),s=u(e.name);z.innerHTML=`
            <div class="csm-preview-card">
                <div class="csm-preview-top">
                    <img src="${n}" class="csm-preview-avatar" data-fallback-src="favicon.svg">
                    <div>
                        <h4 style="margin:0; font-size:1.15rem; color:var(--color-gold-base); font-family:var(--font-heading);">${s}</h4>
                        <div style="font-size:0.8rem; color:var(--color-text-muted); margin-top:2px;">
                            ${u(e.size||"")} ${u(e.type||"")} \u2022 CR ${u(formatCrDisplay(e.cr))} [${u(e.source||"")}]
                        </div>
                    </div>
                </div>
                <div style="padding:24px; text-align:center; color:var(--color-text-muted);">
                    <i class="fa-solid fa-circle-notch fa-spin" style="font-size:1.5rem; color:var(--color-gold-base); margin-bottom:8px;"></i>
                    <div style="font-size:0.85rem;">Hydrating full statblock...</div>
                </div>
            </div>
        `,E.style.display="flex",X.innerHTML=`<strong>${s}</strong> <span style="color:var(--color-text-muted); font-size:0.8em;">(CR ${u(formatCrDisplay(e.cr))})</span>`}function de(e){const n=getCreatureTokenUrl(e),s=formatCrDisplay(e.cr);let r="\u2014";typeof e.hp=="number"?r=String(e.hp):e.hp&&e.hp.average!==void 0&&(r=`${e.hp.average}${e.hp.formula?` (${e.hp.formula})`:""}`);let a="\u2014";if(Array.isArray(e.ac)&&e.ac.length>0){const f=e.ac[0];a=typeof f=="object"?`${f.ac}${f.from?` (${f.from.join(", ")})`:""}`:String(f)}else e.ac!==void 0&&(a=String(e.ac));let o="30 ft.";typeof e.speed=="string"?o=e.speed:typeof e.speed=="object"&&e.speed!==null&&(o=Object.entries(e.speed).map(([f,m])=>f==="walk"?`${m} ft.`:`${f} ${typeof m=="object"?m.number:m} ft.`).join(", "));const d=[{key:"STR",val:e.str||10},{key:"DEX",val:e.dex||10},{key:"CON",val:e.con||10},{key:"INT",val:e.int||10},{key:"WIS",val:e.wis||10},{key:"CHA",val:e.cha||10}],v=f=>!Array.isArray(f)||f.length===0?"":f.map(m=>{const ve=m.name?`<strong>${m.name}.</strong> `:"";let j="";return Array.isArray(m.entries)?j=m.entries.map(R=>typeof R=="string"?R:R.text||"").join(" "):typeof m=="string"&&(j=m),`<div class="csm-statblock-entry">${ve}${j}</div>`}).join(""),w=v(e.trait),S=v(e.action),J=v(e.bonus),K=v(e.reaction),Y=v(e.legendary);z.innerHTML=`
            <div class="csm-preview-card">
                <!-- Header -->
                <div class="csm-preview-top">
                    <img src="${u(Z(n))}" class="csm-preview-avatar" data-fallback-src="favicon.svg">
                    <div style="flex:1;">
                        <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                            <h4 style="margin:0; font-size:1.25rem; color:var(--color-gold-base); font-family:var(--font-heading);">${u(e.name)}</h4>
                            <span class="csm-source-badge">${u(e.source||"SRD")} ${u(e.edition||"")}</span>
                        </div>
                        <div style="font-size:0.8rem; color:var(--color-text-muted); font-style:italic; margin-top:2px;">
                            ${e.size?u(ue(e.size)):"Medium"} ${u(e.type||"creature")}${e.subtype?` (${u(e.subtype)})`:""}, ${u(e.alignment||"unaligned")}
                        </div>
                    </div>
                </div>

                <!-- Core Stats Strip -->
                <div class="csm-core-stats-grid">
                    <div class="csm-stat-box">
                        <span class="csm-stat-lbl">Armor Class</span>
                        <span class="csm-stat-val">${a}</span>
                    </div>
                    <div class="csm-stat-box">
                        <span class="csm-stat-lbl">Hit Points</span>
                        <span class="csm-stat-val">${r}</span>
                    </div>
                    <div class="csm-stat-box">
                        <span class="csm-stat-lbl">Speed</span>
                        <span class="csm-stat-val">${o}</span>
                    </div>
                    <div class="csm-stat-box">
                        <span class="csm-stat-lbl">Challenge</span>
                        <span class="csm-stat-val">CR ${s}</span>
                    </div>
                </div>

                <!-- Ability Scores Grid -->
                <div class="csm-abilities-grid">
                    ${d.map(f=>`
                        <div class="csm-ability-box">
                            <span class="csm-ability-key">${f.key}</span>
                            <span class="csm-ability-val">${f.val}</span>
                            <span class="csm-ability-mod">${formatAbilityModifier(f.val)}</span>
                        </div>
                    `).join("")}
                </div>

                <!-- Metadata details: Senses, Languages, Resistances -->
                <div class="csm-meta-details">
                    ${e.save?`<div><strong>Saving Throws:</strong> ${fe(e.save)}</div>`:""}
                    ${e.skill?`<div><strong>Skills:</strong> ${pe(e.skill)}</div>`:""}
                    ${e.senses?`<div><strong>Senses:</strong> ${Array.isArray(e.senses)?e.senses.join(", "):e.senses}</div>`:""}
                    ${e.languages?`<div><strong>Languages:</strong> ${Array.isArray(e.languages)?e.languages.join(", "):e.languages}</div>`:""}
                    ${e.resistances?`<div><strong>Damage Resistances:</strong> ${Array.isArray(e.resistances)?e.resistances.join(", "):e.resistances}</div>`:""}
                    ${e.immunities?`<div><strong>Damage Immunities:</strong> ${Array.isArray(e.immunities)?e.immunities.join(", "):e.immunities}</div>`:""}
                    ${e.vulnerabilities?`<div><strong>Damage Vulnerabilities:</strong> ${Array.isArray(e.vulnerabilities)?e.vulnerabilities.join(", "):e.vulnerabilities}</div>`:""}
                </div>

                <!-- Traits -->
                ${w?`<div class="csm-section"><div class="csm-section-heading">Traits</div>${w}</div>`:""}

                <!-- Actions -->
                ${S?`<div class="csm-section"><div class="csm-section-heading">Actions</div>${S}</div>`:""}

                <!-- Bonus Actions -->
                ${J?`<div class="csm-section"><div class="csm-section-heading">Bonus Actions</div>${J}</div>`:""}

                <!-- Reactions -->
                ${K?`<div class="csm-section"><div class="csm-section-heading">Reactions</div>${K}</div>`:""}

                <!-- Legendary Actions -->
                ${Y?`<div class="csm-section"><div class="csm-section-heading">Legendary Actions</div>${Y}</div>`:""}
            </div>
        `,E.style.display="flex",X.innerHTML=`<strong>${u(e.name)}</strong> <span style="color:var(--color-text-muted); font-size:0.8em;">(CR ${u(s)})</span>`}function ue(e){return{T:"Tiny",S:"Small",M:"Medium",L:"Large",H:"Huge",G:"Gargantuan"}[e]||e}function fe(e){return!e||typeof e!="object"?"":Object.entries(e).map(([n,s])=>`${n.toUpperCase()} ${s}`).join(", ")}function pe(e){return!e||typeof e!="object"?"":Object.entries(e).map(([n,s])=>`${n.replace(/\b\w/g,r=>r.toUpperCase())} ${s}`).join(", ")}let k=null,h=null;const A=()=>{k&&window.removeEventListener("keydown",k),h&&clearTimeout(h),C.remove(),c.remove()};k=e=>{e.key==="Escape"&&A()},window.addEventListener("keydown",k),C.addEventListener("click",A),ne.addEventListener("click",A),ie.addEventListener("click",()=>{c.classList.remove("csm-mobile-preview-active")}),ae.addEventListener("click",()=>{if(!t.selectedMonster)return;const e=t.selectedMonster,n=t.fullMonster||e;A(),typeof H=="function"&&H(e,n)}),T.addEventListener("input",e=>{t.searchQuery=e.target.value,L.style.display=t.searchQuery?"block":"none",clearTimeout(h),h=setTimeout(()=>{g()},100)}),L.addEventListener("click",()=>{h&&clearTimeout(h),T.value="",t.searchQuery="",L.style.display="none",g(),T.focus()}),I.addEventListener("change",e=>{t.crMin=e.target.value?parseCrToNumeric(e.target.value):-1,g()}),Q.addEventListener("change",e=>{t.crMax=e.target.value?parseCrToNumeric(e.target.value):999,g()}),O.addEventListener("change",e=>{t.type=e.target.value,g()}),x.addEventListener("click",()=>{t.isAdvancedDrawerOpen=!t.isAdvancedDrawerOpen,se.style.display=t.isAdvancedDrawerOpen?"block":"none"}),re.addEventListener("click",()=>{t.crMin=-1,t.crMax=999,t.type="",t.sources.clear(),t.sizes.clear(),t.environments.clear(),I.value="",Q.value="",O.value="",c.querySelectorAll('.csm-checkbox-label input[type="checkbox"]').forEach(e=>{e.checked=!1}),g()}),G.querySelectorAll(".csm-th").forEach(e=>{e.addEventListener("click",()=>{const n=e.dataset.sort;t.sortCol===n?t.sortDir=t.sortDir==="asc"?"desc":"asc":(t.sortCol=n,t.sortDir="asc"),G.querySelectorAll(".csm-th").forEach(s=>{const r=s.querySelector(".csm-sort-icon");s===e?(s.classList.add("sorted"),r&&(n==="name"?r.className=t.sortDir==="asc"?"fa-solid fa-arrow-down-a-z csm-sort-icon":"fa-solid fa-arrow-up-z-a csm-sort-icon":n==="crNumeric"?r.className=t.sortDir==="asc"?"fa-solid fa-arrow-down-1-9 csm-sort-icon":"fa-solid fa-arrow-up-9-1 csm-sort-icon":r.className=t.sortDir==="asc"?"fa-solid fa-arrow-down-short-wide csm-sort-icon":"fa-solid fa-arrow-up-wide-short csm-sort-icon")):(s.classList.remove("sorted"),r&&(r.className="fa-solid fa-sort csm-sort-icon"))}),g()})}),g()}typeof window<"u"&&(window.VTT=window.VTT||{},window.VTT.openCreatureSelectorModal=openCreatureSelectorModal);
