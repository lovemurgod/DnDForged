import{getItemFullDescription as V,renderItemPreview as N}from"./item-description.js?v=mxonw4yz";import{runItemAutomationWizard as F}from"./item-wizard.js?v=mxonw4yz";import{escapeHtml as U}from"../../vtt-utils.js?v=mxonw4yz";export const RARITY_ORDER={none:0,mundane:0,"":0,common:1,uncommon:2,rare:3,"very rare":4,legendary:5,artifact:6,varies:7,"unknown (magic)":8,unknown:9};export function getNormalizedRarity(a){if(!a||!a.rarity)return"none";const c=String(a.rarity).trim().toLowerCase();return c==="none"||c==="mundane"?"none":c}export function getRarityBadgeHtml(a){const c=(a||"none").toLowerCase().trim(),v=c==="none"||c==="mundane"||!c?"Mundane":c.charAt(0).toUpperCase()+c.slice(1);return`<span class="rarity-badge ${c==="very rare"?"rarity-very-rare":c==="none"||c==="mundane"||!c?"rarity-none":`rarity-${c}`}">${v}</span>`}let w=null,m={query:"",mode:"all",type:"all",source:"all",rarity:"all",sortCol:"name",sortDir:"asc"},L=null,A=[],T=0,M=0,q=0,D=!1;const $=50;export function getItemCache(){return w}export function invalidateItemCache(){w=null}export function setItemCache(a){w=a}export function updateSortHeaderIcons(){const a=document.getElementById("pc-sort-name"),c=document.getElementById("pc-sort-rarity"),v=document.getElementById("pc-sort-name-icon"),y=document.getElementById("pc-sort-rarity-icon");!a||!c||!v||!y||(m.sortCol==="name"?(a.classList.add("active-sort"),c.classList.remove("active-sort"),v.className=m.sortDir==="asc"?"fa-solid fa-arrow-down-a-z sort-icon":"fa-solid fa-arrow-up-z-a sort-icon",y.className="fa-solid fa-sort sort-icon"):(c.classList.add("active-sort"),a.classList.remove("active-sort"),y.className=m.sortDir==="asc"?"fa-solid fa-arrow-down-wide-short sort-icon":"fa-solid fa-arrow-up-short-wide sort-icon",v.className="fa-solid fa-sort sort-icon"))}export function populateItemFilterDropdowns(a,c=null){const v=document.getElementById("pc-item-filter-type"),y=document.getElementById("pc-item-filter-source");if(!v||!y)return;let b=[],I=[];if(c&&Array.isArray(c.types)&&Array.isArray(c.sources))b=c.types,I=c.sources;else if(a){const s=new Set,e=new Set;a.forEach(n=>{n.type?s.add(n.type):n.weaponCategory&&s.add(n.weaponCategory),n.source&&e.add(n.source)}),b=Array.from(s).sort((n,p)=>n.localeCompare(p)),I=Array.from(e).sort((n,p)=>n.localeCompare(p))}else return;const S=v.value,l=y.value;v.innerHTML='<option value="all">All Types</option>'+b.map(s=>`<option value="${s.replace(/"/g,"&quot;")}">${s}</option>`).join(""),y.innerHTML='<option value="all">All Sources</option>'+I.map(s=>`<option value="${s.replace(/"/g,"&quot;")}">${s}</option>`).join(""),b.includes(S)&&(v.value=S),I.includes(l)&&(y.value=l)}export function updateItemSelectedCount(){const a=window._vttSelectedItemMap?window._vttSelectedItemMap.size:document.querySelectorAll(".pc-item-select:checked").length,c=document.getElementById("pc-item-selected-count");c&&(c.textContent=`${a} item${a!==1?"s":""} selected`)}export function ensureItemModalsExist(a={}){if(document.getElementById("pc-item-modal"))return;const{getCurrentChar:c=()=>window.currentChar,saveAndEmit:v=e=>window.saveAndEmit?.(e),renderSheetData:y=e=>window.renderSheetData?.(e),getDisplaySourceBadge:b=e=>window.getDisplaySourceBadge?window.getDisplaySourceBadge(e):e}=a,I=document.createElement("div");I.innerHTML=`
        <div id="pc-item-overlay" class="vtt-sheet-submodal-overlay vtt-hidden" style="position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.6); z-index:3000;"></div>

        <div id="pc-item-modal" class="vtt-sheet-submodal vtt-hidden pc-item-modal-dialog" style="position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background:#18181b; border:1px solid var(--color-border-subtle); border-radius:10px; z-index:3010; box-shadow:0 8px 32px rgba(0,0,0,0.65);">
            <div style="padding:14px 18px; border-bottom:1px solid var(--color-border-subtle); display:flex; justify-content:space-between; align-items:center; background:rgba(0,0,0,0.25);">
                <div style="display:flex; align-items:center; gap:10px;">
                    <i class="fa-solid fa-backpack text-gradient-gold" style="font-size:1.15rem;"></i>
                    <h3 style="margin:0; font-size:1.1rem; color:var(--color-gold-base); font-family:var(--font-heading);">Add Item</h3>
                </div>
                <button class="btn btn-icon" id="pc-item-modal-close" style="color:var(--color-text-muted);"><i class="fa-solid fa-times"></i></button>
            </div>

            <div class="pc-item-toolbar">
                <div class="pc-item-toolbar-search">
                    <i class="fa-solid fa-magnifying-glass"></i>
                    <input type="text" id="pc-item-search" placeholder="Search by name, type, properties..." autocomplete="off">
                </div>
                <div class="pc-item-segmented" id="pc-item-mode-segmented">
                    <button type="button" class="pc-item-segmented-btn active" data-mode="all">All Items</button>
                    <button type="button" class="pc-item-segmented-btn" data-mode="magic">Magic Only</button>
                    <button type="button" class="pc-item-segmented-btn" data-mode="mundane">Mundane Only</button>
                </div>
                <select id="pc-item-filter-type" class="pc-item-filter-select">
                    <option value="all">All Types</option>
                </select>
                <select id="pc-item-filter-rarity" class="pc-item-filter-select">
                    <option value="all">All Rarities</option>
                    <option value="none">Mundane / None</option>
                    <option value="common">Common</option>
                    <option value="uncommon">Uncommon</option>
                    <option value="rare">Rare</option>
                    <option value="very rare">Very Rare</option>
                    <option value="legendary">Legendary</option>
                    <option value="artifact">Artifact</option>
                </select>
                <select id="pc-item-filter-source" class="pc-item-filter-select">
                    <option value="all">All Sources</option>
                </select>
            </div>

            <div class="pc-item-split-body">
                <div class="pc-item-table-pane">
                    <div class="pc-item-table-scroll scroll-styled" id="pc-item-table-scroll">
                        <table class="pc-item-table">
                            <thead>
                                <tr>
                                    <th class="sortable active-sort" id="pc-sort-name" style="width:70%;">
                                        Name <i class="fa-solid fa-arrow-down-a-z sort-icon" id="pc-sort-name-icon"></i>
                                    </th>
                                    <th class="sortable" id="pc-sort-rarity" style="width:30%; text-align:center;">
                                        Rarity <i class="fa-solid fa-sort sort-icon" id="pc-sort-rarity-icon"></i>
                                    </th>
                                </tr>
                            </thead>
                            <tbody id="pc-item-tbody">
                                <tr><td colspan="2" style="text-align:center; padding:30px; color:var(--color-text-muted);">Loading items...</td></tr>
                            </tbody>
                        </table>
                    </div>
                    <div class="pc-item-count-footer">
                        <span id="pc-item-count-indicator">Showing 0 of 0 items</span>
                        <span style="font-size:0.7rem; opacity:0.7;"><i class="fa-solid fa-angles-down"></i> Scroll for more</span>
                    </div>
                </div>

                <div class="pc-item-preview-pane scroll-styled" id="pc-item-preview-pane">
                    <div style="text-align:center; padding:40px 10px; color:var(--color-text-muted);">
                        <i class="fa-solid fa-hand-pointer" style="font-size:1.8rem; margin-bottom:12px; opacity:0.4;"></i>
                        <div>Select an item from the list to preview details</div>
                    </div>
                </div>
            </div>

            <div style="padding:12px 18px; border-top:1px solid var(--color-border-subtle); display:flex; justify-content:space-between; background:rgba(0,0,0,0.3); align-items:center;">
                <span id="pc-item-selected-count" style="font-size:0.88rem; color:var(--color-text-muted); font-weight:500;">0 items selected</span>
                <div style="display:flex; gap:10px;">
                    <button type="button" class="btn btn-secondary btn-sm" id="pc-item-modal-cancel">Cancel</button>
                    <button type="button" id="pc-item-modal-add" class="btn btn-primary btn-sm"><i class="fa-solid fa-plus"></i> Add Selected Items</button>
                </div>
            </div>
        </div>

        <!-- Custom Item Modal -->
        <div id="pc-custom-item-modal" class="vtt-sheet-submodal vtt-sheet-submodal-high vtt-hidden" style="position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background:#1e1e1e; border:1px solid var(--color-border-subtle); border-radius:8px; z-index:3025; width:400px; max-width:90vw; display:flex; flex-direction:column; box-shadow:0 4px 12px rgba(0,0,0,0.5);">
            <div style="padding:16px; border-bottom:1px solid var(--color-border-subtle); display:flex; justify-content:space-between; align-items:center;">
                <h3 id="pc-custom-item-modal-title" style="margin:0; color:var(--color-gold-base);">Custom Item</h3>
                <button class="btn btn-icon" id="pc-custom-item-modal-close" style="color:var(--color-text-muted);"><i class="fa-solid fa-times"></i></button>
            </div>
            <div style="padding:16px; display:flex; flex-direction:column; gap:12px;">
                <div>
                    <label style="display:block; margin-bottom:4px; font-size:0.85rem; color:var(--color-text-secondary);">Item Name</label>
                    <input type="text" id="pc-custom-item-name" style="width:100%;" class="form-control" placeholder="e.g. Health Potion">
                </div>
                <div>
                    <label style="display:block; margin-bottom:4px; font-size:0.85rem; color:var(--color-text-secondary);">Item Type</label>
                    <select id="pc-custom-item-type" style="width:100%;" class="form-control">
                        <option value="gear">Mundane Gear / Item</option>
                        <option value="weapon">Weapon</option>
                        <option value="armor">Armor / Shield</option>
                    </select>
                </div>
                <div id="pc-custom-item-weapon-fields" class="vtt-hidden" style="display:flex; flex-direction:column; gap:8px;">
                    <div style="display:flex; gap:12px;">
                        <div style="flex:1;">
                            <label style="display:block; margin-bottom:4px; font-size:0.85rem; color:var(--color-text-secondary);">Damage Dice</label>
                            <input type="text" id="pc-custom-item-dmg" style="width:100%;" class="form-control" placeholder="e.g. 1d8">
                        </div>
                        <div style="flex:1;">
                            <label style="display:block; margin-bottom:4px; font-size:0.85rem; color:var(--color-text-secondary);">Damage Type</label>
                            <input type="text" id="pc-custom-item-dmg-type" style="width:100%;" class="form-control" placeholder="e.g. Slashing">
                        </div>
                    </div>
                    <div style="display:flex; gap:16px; align-items:center; margin-top:2px;">
                        <label style="display:flex; align-items:center; gap:6px; font-size:0.8rem; cursor:pointer;">
                            <input type="checkbox" id="pc-custom-item-finesse"> Finesse
                        </label>
                        <label style="display:flex; align-items:center; gap:6px; font-size:0.8rem; cursor:pointer;">
                            <input type="checkbox" id="pc-custom-item-ranged"> Ranged
                        </label>
                    </div>
                </div>
                <div id="pc-custom-item-armor-fields" class="vtt-hidden" style="display:flex; gap:12px;">
                    <div style="flex:1;">
                        <label style="display:block; margin-bottom:4px; font-size:0.85rem; color:var(--color-text-secondary);">Base AC / Shield Bonus</label>
                        <input type="number" id="pc-custom-item-ac" style="width:100%;" class="form-control" placeholder="e.g. 14 or 2" min="0">
                    </div>
                    <div style="flex:1;">
                        <label style="display:block; margin-bottom:4px; font-size:0.85rem; color:var(--color-text-secondary);">Armor Category</label>
                        <select id="pc-custom-item-armor-cat" style="width:100%;" class="form-control">
                            <option value="light">Light Armor</option>
                            <option value="medium">Medium Armor</option>
                            <option value="heavy">Heavy Armor</option>
                            <option value="shield">Shield</option>
                        </select>
                    </div>
                </div>
                <div style="display:flex; gap:12px;">
                    <div style="flex:1;">
                        <label style="display:block; margin-bottom:4px; font-size:0.85rem; color:var(--color-text-secondary);">Weight (lb)</label>
                        <input type="number" id="pc-custom-item-weight" style="width:100%;" class="form-control" placeholder="0" min="0" step="any">
                    </div>
                    <div style="flex:1;">
                        <label style="display:block; margin-bottom:4px; font-size:0.85rem; color:var(--color-text-secondary);">Quantity</label>
                        <input type="number" id="pc-custom-item-qty" style="width:100%;" class="form-control" value="1" min="1">
                    </div>
                </div>
                <div>
                    <label style="display:block; margin-bottom:4px; font-size:0.85rem; color:var(--color-text-secondary);">Description (Optional)</label>
                    <textarea id="pc-custom-item-desc" style="width:100%; height:80px; resize:vertical;" class="form-control" placeholder="Item description..."></textarea>
                </div>
            </div>
            <div style="padding:12px 16px; border-top:1px solid var(--color-border-subtle); display:flex; justify-content:space-between; align-items:center; background:rgba(0,0,0,0.2);">
                <button id="pc-custom-item-modal-del" class="btn btn-danger btn-xs" style="display:none;"><i class="fa-solid fa-trash"></i> Delete Item</button>
                <button id="pc-custom-item-modal-add" class="btn btn-primary btn-xs">Save Item</button>
            </div>
        </div>

        <!-- Item Automation Wizard Modal -->
        <div id="pc-item-automation-overlay" class="vtt-sheet-submodal-overlay vtt-sheet-submodal-high vtt-hidden" style="position:fixed; top:0; left:0; width:100%; height:100%; background:transparent; backdrop-filter:none; z-index:3020;"></div>
        <div id="pc-item-automation-modal" class="vtt-sheet-submodal vtt-sheet-submodal-high vtt-hidden" style="position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background:#18181b; border:1.5px solid var(--color-gold-base); border-radius:10px; z-index:3025; width:480px; max-width:92vw; display:flex; flex-direction:column; box-shadow:0 8px 32px rgba(0,0,0,0.7), 0 0 0 1px var(--color-gold-base); overflow:hidden; font-family:var(--font-primary, sans-serif);">
            <div style="padding:14px 18px; border-bottom:1px solid rgba(255,255,255,0.08); background:rgba(0,0,0,0.35); display:flex; justify-content:space-between; align-items:center;">
                <div style="display:flex; align-items:center; gap:10px;">
                    <i id="pc-automation-icon" class="fa-solid fa-wand-magic-sparkles text-gradient-gold" style="font-size:1.15rem;"></i>
                    <h3 id="pc-automation-title" style="margin:0; font-size:1.05rem; color:var(--color-gold-base); font-family:var(--font-heading);">Item Automation</h3>
                </div>
                <span id="pc-automation-step-indicator" style="font-size:0.75rem; color:var(--color-text-muted); background:rgba(255,255,255,0.08); padding:2px 8px; border-radius:10px;">Step 1 of 1</span>
            </div>
            <div id="pc-automation-body" style="padding:18px; font-size:0.875rem; line-height:1.5; color:var(--color-text-primary);">
                <!-- Injected step content -->
            </div>
            <div id="pc-automation-actions" style="padding:12px 18px; border-top:1px solid rgba(255,255,255,0.08); display:flex; justify-content:flex-end; gap:8px; background:rgba(0,0,0,0.25);">
                <!-- Injected step action buttons -->
            </div>
        </div>
    `,document.body.appendChild(I);const S=()=>{document.getElementById("pc-item-modal")?.classList.add("vtt-hidden"),document.getElementById("pc-item-overlay")?.classList.add("vtt-hidden")};document.getElementById("pc-item-modal-close")?.addEventListener("click",S),document.getElementById("pc-item-modal-cancel")?.addEventListener("click",S),document.getElementById("pc-item-overlay")?.addEventListener("click",()=>{const e=document.getElementById("pc-custom-item-modal"),n=document.getElementById("pc-item-modal");e&&!e.classList.contains("vtt-hidden")?(e.classList.add("vtt-hidden"),n&&n.classList.contains("vtt-hidden")&&document.getElementById("pc-item-overlay")?.classList.add("vtt-hidden")):n&&!n.classList.contains("vtt-hidden")&&(n.classList.add("vtt-hidden"),document.getElementById("pc-item-overlay")?.classList.add("vtt-hidden"))}),document.getElementById("pc-item-automation-overlay")?.addEventListener("click",()=>{document.getElementById("pc-item-automation-modal")?.classList.add("vtt-hidden"),document.getElementById("pc-item-automation-overlay")?.classList.add("vtt-hidden")}),document.getElementById("pc-custom-item-modal-close")?.addEventListener("click",()=>{document.getElementById("pc-custom-item-modal")?.classList.add("vtt-hidden"),document.getElementById("pc-item-modal")?.classList.contains("vtt-hidden")&&document.getElementById("pc-item-overlay")?.classList.add("vtt-hidden")}),document.getElementById("pc-custom-item-modal-del")?.addEventListener("click",()=>{const e=c();if(!e)return;const p=document.getElementById("pc-custom-item-modal-add")?.dataset.editIdx;p!=null&&p!==""&&confirm("Delete this item?")&&(e.equipment.splice(parseInt(p),1),v(e),y(e),document.getElementById("pc-custom-item-modal")?.classList.add("vtt-hidden"),document.getElementById("pc-item-modal")?.classList.contains("vtt-hidden")&&document.getElementById("pc-item-overlay")?.classList.add("vtt-hidden"))}),document.getElementById("pc-custom-item-type")?.addEventListener("change",e=>{const n=e.target.value;document.getElementById("pc-custom-item-weapon-fields")?.classList.toggle("vtt-hidden",n!=="weapon"),document.getElementById("pc-custom-item-armor-fields")?.classList.toggle("vtt-hidden",n!=="armor")}),document.getElementById("pc-custom-item-modal-add")?.addEventListener("click",e=>{const n=c();if(!n)return;const p=document.getElementById("pc-custom-item-name"),r=p.value.trim();if(!r){p.focus();return}const o=document.getElementById("pc-custom-item-weight").value||"0",d=document.getElementById("pc-custom-item-qty").value||"1",u=document.getElementById("pc-custom-item-desc").value||"",h=document.getElementById("pc-custom-item-type")?.value||"gear",i=e.currentTarget.dataset.editIdx,g=[];if(i!==void 0){const t=n.equipment[i];if(t){if(t.name=r,t.weight=o,t.qty=d,t.description=u,t.itemType=h,h==="weapon")t.isWeapon=!0,t.dmg1=document.getElementById("pc-custom-item-dmg")?.value||"1d8",t.dmgType=document.getElementById("pc-custom-item-dmg-type")?.value||"Slashing",t.isFinesse=!!document.getElementById("pc-custom-item-finesse")?.checked,t.isRanged=!!document.getElementById("pc-custom-item-ranged")?.checked;else if(h==="armor"){t.isArmor=!0;const f=document.getElementById("pc-custom-item-armor-cat")?.value||"medium";t.armorCategory=f,f==="shield"?(t.type="Shield",t.rawType="S",t.bonusAc=parseInt(document.getElementById("pc-custom-item-ac")?.value)||2):(t.type="Armor",t.rawType=f==="light"?"LA":f==="heavy"?"HA":"MA",t.ac=parseInt(document.getElementById("pc-custom-item-ac")?.value)||14)}}}else{n.equipment||(n.equipment=[]);const t={id:"eq_"+Date.now()+Math.random().toString(36).substr(2,5),name:r,qty:d,weight:o,description:u,itemType:h};if(h==="weapon")t.isWeapon=!0,t.type="Weapon",t.dmg1=document.getElementById("pc-custom-item-dmg")?.value||"1d8",t.dmgType=document.getElementById("pc-custom-item-dmg-type")?.value||"Slashing",t.isFinesse=!!document.getElementById("pc-custom-item-finesse")?.checked,t.isRanged=!!document.getElementById("pc-custom-item-ranged")?.checked,t.properties=[],t.isFinesse&&t.properties.push("finesse"),t.isRanged&&t.properties.push("ammunition","range"),t.macroTemplate={attackStat:"auto",isFinesse:t.isFinesse,isRanged:t.isRanged,damageRows:[{formula:t.dmg1,stat:"auto",type:t.dmgType,label:""}]},g.push({type:"weapon",item:t,name:t.name,desc:t.description});else if(h==="armor"){t.isArmor=!0;const f=document.getElementById("pc-custom-item-armor-cat")?.value||"medium";t.armorCategory=f,f==="shield"?(t.type="Shield",t.rawType="S",t.bonusAc=parseInt(document.getElementById("pc-custom-item-ac")?.value)||2):(t.type="Armor",t.rawType=f==="light"?"LA":f==="heavy"?"HA":"MA",t.ac=parseInt(document.getElementById("pc-custom-item-ac")?.value)||14),g.push({type:"ac",item:t,name:t.name,desc:t.description})}n.equipment.push(t)}v(n),y(n),document.getElementById("pc-custom-item-modal")?.classList.add("vtt-hidden"),document.getElementById("pc-item-modal")?.classList.contains("vtt-hidden")&&document.getElementById("pc-item-overlay")?.classList.add("vtt-hidden"),g.length>0&&F(g,{getCurrentChar:c,ensureItemModalsExist:()=>ensureItemModalsExist(a),saveAndEmit:v,renderSheetData:y})});let l=null;document.getElementById("pc-item-search")?.addEventListener("input",e=>{m.query=e.target.value,clearTimeout(l),l=setTimeout(()=>{renderItemSearchList(a)},120)}),document.querySelectorAll("#pc-item-mode-segmented .pc-item-segmented-btn").forEach(e=>{e.addEventListener("click",()=>{document.querySelectorAll("#pc-item-mode-segmented .pc-item-segmented-btn").forEach(n=>n.classList.remove("active")),e.classList.add("active"),m.mode=e.dataset.mode||"all",renderItemSearchList(a)})}),document.getElementById("pc-item-filter-type")?.addEventListener("change",e=>{m.type=e.target.value,renderItemSearchList(a)}),document.getElementById("pc-item-filter-rarity")?.addEventListener("change",e=>{m.rarity=e.target.value,renderItemSearchList(a)}),document.getElementById("pc-item-filter-source")?.addEventListener("change",e=>{m.source=e.target.value,renderItemSearchList(a)}),document.getElementById("pc-sort-name")?.addEventListener("click",()=>{m.sortCol==="name"?m.sortDir=m.sortDir==="asc"?"desc":"asc":(m.sortCol="name",m.sortDir="asc"),updateSortHeaderIcons(),renderItemSearchList(a)}),document.getElementById("pc-sort-rarity")?.addEventListener("click",()=>{m.sortCol==="rarity"?m.sortDir=m.sortDir==="asc"?"desc":"asc":(m.sortCol="rarity",m.sortDir="asc"),updateSortHeaderIcons(),renderItemSearchList(a)});const s=document.getElementById("pc-item-table-scroll");s&&s.addEventListener("scroll",()=>{s.scrollTop+s.clientHeight>=s.scrollHeight-80&&renderNextItemChunk(a)}),document.getElementById("pc-item-modal-add")?.addEventListener("click",async()=>{const e=c();if(!e)return;const n=window._vttSelectedItemMap?Array.from(window._vttSelectedItemMap.values()):[];if(!n.length)return;window._vttSelectedItemMap.clear(),updateItemSelectedCount(),document.getElementById("pc-item-modal")?.classList.add("vtt-hidden"),document.getElementById("pc-item-overlay")?.classList.add("vtt-hidden"),e.equipment||(e.equipment=[]);const p=[];for(const r of n){const o=r.catItem;if(o&&Array.isArray(o.packContents)&&o.packContents.length>0){for(const d of o.packContents)if(typeof d=="string"){const[u,h]=d.split("|"),i=w?.items?.find(g=>g.name.toLowerCase()===u.toLowerCase());e.equipment.push({id:"eq_"+Date.now()+Math.random().toString(36).substr(2,5),name:i?i.name:u.charAt(0).toUpperCase()+u.slice(1),qty:1,weight:i&&i.weight||0,description:i&&(i.descriptionMarkdown||i.descriptionHtml)||"",source:i?.source||h||r.source})}else if(typeof d=="object"&&d!==null)if(d.item){const[u,h]=d.item.split("|"),i=w?.items?.find(g=>g.name.toLowerCase()===u.toLowerCase());e.equipment.push({id:"eq_"+Date.now()+Math.random().toString(36).substr(2,5),name:i?i.name:u.charAt(0).toUpperCase()+u.slice(1),qty:d.quantity||1,weight:i&&i.weight||0,description:i&&(i.descriptionMarkdown||i.descriptionHtml)||"",source:i?.source||h||r.source})}else d.special&&e.equipment.push({id:"eq_"+Date.now()+Math.random().toString(36).substr(2,5),name:d.special,qty:d.quantity||1,weight:0,description:"",source:r.source})}else{let d=o?.descriptionMarkdown||r.desc||o?.descriptionHtml||"";if(!d&&r.source&&r.itemId)try{const t=await fetch(`/api/item/${encodeURIComponent(r.source)}/${encodeURIComponent(r.itemId)}`);if(t.ok){const f=await t.json();d=f.descriptionMarkdown||f.descriptionHtml||(Array.isArray(f.entries)?f.entries.map(x=>typeof x=="string"?x:JSON.stringify(x)).join(`

`):"")}}catch{}e.equipment.push({id:"eq_"+Date.now()+Math.random().toString(36).substr(2,5),name:r.name,qty:1,weight:r.weight,description:d,source:r.source}),o&&(o.macroTemplate||o.isWeapon||o.dmg1||o.weaponCategory||o.rawType==="M"||o.rawType==="R"||o.type&&o.type.toLowerCase().includes("weapon"))&&p.push({type:"weapon",item:o,name:r.name,desc:d}),o&&(o.isArmor||o.ac!==null&&o.ac!==void 0||o.bonusAc||o.armor||o.rawType==="LA"||o.rawType==="MA"||o.rawType==="HA"||o.rawType==="S"||o.type&&(o.type.toLowerCase().includes("armor")||o.type==="Shield"))&&p.push({type:"ac",item:o,name:r.name,desc:d});let i=!1,g=[];if(o&&o.attachedSpells){if(Array.isArray(o.attachedSpells))g=o.attachedSpells;else if(typeof o.attachedSpells=="object"){let t=function(f){const x=[];for(const E in f)if(typeof f[E]=="string")x.push(f[E]);else if(Array.isArray(f[E]))for(const C of f[E])typeof C=="string"?x.push(C):typeof C=="object"&&x.push(...t(C));else typeof f[E]=="object"&&f[E]!==null&&x.push(...t(f[E]));return x};g=Array.from(new Set(t(o.attachedSpells)))}g.length>0&&(i=!0)}i&&p.push({type:"spells",item:o,name:r.name,desc:d,spells:g})}}v(e),y(e),p.length>0&&F(p,{getCurrentChar:c,ensureItemModalsExist:()=>ensureItemModalsExist(a),saveAndEmit:v,renderSheetData:y})})}export function openCustomItemModal(a=null,c={}){const{getCurrentChar:v=()=>window.currentChar}=c,y=v();if(!y)return;ensureItemModalsExist(c);const b=a!==null;let I="",S="",l="1",s="",e="gear",n="",p="",r=!1,o=!1,d="",u="medium";if(b&&y.equipment&&y.equipment[a]){const B=y.equipment[a];I=B.name||"",S=B.weight||"",l=B.qty||"1",s=B.description||"",e=B.itemType||(B.isWeapon?"weapon":B.isArmor?"armor":"gear"),n=B.dmg1||"",p=B.dmgType||"",r=!!B.isFinesse,o=!!B.isRanged,d=B.bonusAc!==void 0?B.bonusAc:B.ac!==void 0?B.ac:"",u=B.armorCategory||(B.type==="Shield"||B.rawType==="S"?"shield":"medium")}const h=document.getElementById("pc-custom-item-name"),i=document.getElementById("pc-custom-item-weight"),g=document.getElementById("pc-custom-item-qty"),t=document.getElementById("pc-custom-item-desc"),f=document.getElementById("pc-custom-item-type"),x=document.getElementById("pc-custom-item-dmg"),E=document.getElementById("pc-custom-item-dmg-type"),C=document.getElementById("pc-custom-item-finesse"),H=document.getElementById("pc-custom-item-ranged"),R=document.getElementById("pc-custom-item-ac"),j=document.getElementById("pc-custom-item-armor-cat");h&&(h.value=I),i&&(i.value=S),g&&(g.value=l),t&&(t.value=s),f&&(f.value=e),x&&(x.value=n),E&&(E.value=p),C&&(C.checked=r),H&&(H.checked=o),R&&(R.value=d),j&&(j.value=u),document.getElementById("pc-custom-item-weapon-fields")?.classList.toggle("vtt-hidden",e!=="weapon"),document.getElementById("pc-custom-item-armor-fields")?.classList.toggle("vtt-hidden",e!=="armor");const k=document.getElementById("pc-custom-item-modal-add");k&&(b?(k.dataset.editIdx=a,k.textContent="Save Changes"):(delete k.dataset.editIdx,k.textContent="Save Item"));const _=document.getElementById("pc-custom-item-modal-title");_&&(_.textContent=b?"Edit Item":"Custom Item");const P=document.getElementById("pc-custom-item-modal-del");P&&(P.style.display=b?"inline-block":"none"),document.getElementById("pc-custom-item-modal")?.classList.remove("vtt-hidden"),document.getElementById("pc-item-overlay")?.classList.remove("vtt-hidden"),h?.focus()}export function renderItemSearchList(a={}){if(!w)return;const c=document.getElementById("pc-item-tbody");if(!c)return;if(w.isServerSearch){const r=++q,o=new URLSearchParams({q:(m.query||"").trim(),mode:m.mode||"all",type:m.type||"all",rarity:m.rarity||"all",source:m.source||"all",sortCol:m.sortCol||"name",sortDir:m.sortDir||"asc",limit:String($),offset:"0"}),d=window.VTT?.campaignId||window.VTT?.campaignState?.id;d&&o.set("campaignId",d),fetch(`/api/items/search?${o.toString()}`).then(u=>u.ok?u.json():Promise.reject(new Error(`HTTP ${u.status}`))).then(u=>{if(r!==q)return;const h=Array.isArray(u?.items)?u.items:[];M=typeof u?.total=="number"?u.total:h.length,A=h,T=0,c.innerHTML="";const i=document.getElementById("pc-item-table-scroll");if(i&&(i.scrollTop=0),renderNextItemChunk(a),h.length>0){const g=L?h.find(t=>(t.id||t.name)===(L.id||L.name)):null;z(g||h[0],a)}else{const g=document.getElementById("pc-item-preview-pane");g&&(g.innerHTML=`
                            <div style="text-align:center; padding:40px 10px; color:var(--color-text-muted);">
                                <i class="fa-solid fa-circle-exclamation" style="font-size:1.8rem; margin-bottom:12px; opacity:0.4;"></i>
                                <div>No matching items found.</div>
                            </div>
                        `)}}).catch(()=>{});return}if(!w.items)return;const{items:v}=w,y=(m.query||"").trim().toLowerCase(),b=m.mode||"all",I=m.type||"all",S=m.source||"all",l=m.rarity||"all",s=v.filter(r=>{if(r.type==="GV"||String(r.type).startsWith("GV|"))return!1;const o=getNormalizedRarity(r);if(b==="mundane"){if(o!=="none")return!1}else if(b==="magic"&&o==="none")return!1;if(l!=="all"&&o!==l.toLowerCase()||I!=="all"&&(r.type||r.weaponCategory||"")!==I||S!=="all"&&(r.source||"").toUpperCase()!==S.toUpperCase())return!1;if(y){const d=(r.name||"").toLowerCase(),u=(r.type||r.weaponCategory||"").toLowerCase(),h=(r.source||"").toLowerCase();if(!d.includes(y)&&!u.includes(y)&&!h.includes(y))return!1}return!0}),e=m.sortCol||"name",n=m.sortDir||"asc";s.sort((r,o)=>{if(e==="rarity"){const d=RARITY_ORDER[getNormalizedRarity(r)]??99,u=RARITY_ORDER[getNormalizedRarity(o)]??99;return d!==u?n==="asc"?d-u:u-d:(r.name||"").localeCompare(o.name||"")}else{const d=(r.name||"").localeCompare(o.name||"");return n==="asc"?d:-d}}),A=s,T=0,c.innerHTML="";const p=document.getElementById("pc-item-table-scroll");if(p&&(p.scrollTop=0),renderNextItemChunk(a),s.length>0){const r=L?s.find(o=>(o.id||o.name)===(L.id||L.name)):null;z(r||s[0],a)}else{const r=document.getElementById("pc-item-preview-pane");r&&(r.innerHTML=`
                <div style="text-align:center; padding:40px 10px; color:var(--color-text-muted);">
                    <i class="fa-solid fa-circle-exclamation" style="font-size:1.8rem; margin-bottom:12px; opacity:0.4;"></i>
                    <div>No matching items found.</div>
                </div>
            `)}}function z(a,c={}){const{getDisplaySourceBadge:v=y=>window.getDisplaySourceBadge?window.getDisplaySourceBadge(y):y}=c;N(a,{itemCache:w,getNormalizedRarity,getRarityBadgeHtml,getDisplaySourceBadge:v,updateItemSelectedCount,setActivePreviewItem:y=>{L=y}})}export function renderNextItemChunk(a={}){const c=document.getElementById("pc-item-tbody"),v=document.getElementById("pc-item-count-indicator");if(!c)return;const{getDisplaySourceBadge:y=s=>window.getDisplaySourceBadge?window.getDisplaySourceBadge(s):s}=a;if(A.length===0){c.innerHTML='<tr><td colspan="2" style="text-align:center; padding:30px; color:var(--color-text-muted);">No items found matching your filters.</td></tr>',v&&(v.textContent="Showing 0 of 0 items");return}if(w?.isServerSearch&&T>=A.length&&A.length<M&&!D){D=!0;const s=q,e=new URLSearchParams({q:(m.query||"").trim(),mode:m.mode||"all",type:m.type||"all",rarity:m.rarity||"all",source:m.source||"all",sortCol:m.sortCol||"name",sortDir:m.sortDir||"asc",limit:String($),offset:String(A.length)}),n=window.VTT?.campaignId||window.VTT?.campaignState?.id;n&&e.set("campaignId",n),fetch(`/api/items/search?${e.toString()}`).then(p=>p.ok?p.json():null).then(p=>{D=!1,!(s!==q||!p||!Array.isArray(p.items)||p.items.length===0)&&(A=A.concat(p.items),renderNextItemChunk(a))}).catch(()=>{D=!1});return}const b=A.slice(T,T+$);if(b.length===0)return;let I="";for(let s=0;s<b.length;s++){const e=b[s],n=e.source||"",r=(n||"").toUpperCase()==="XPHB"||(n||"").toUpperCase()==="XDMG"?"#059669":(n||"").toUpperCase()==="PHB"?"#2563eb":"#475569",o=y(n)||n,d=(e.id||e.name+"::"+n).toLowerCase(),u=window._vttSelectedItemMap?window._vttSelectedItemMap.has(d):!1,h=getNormalizedRarity(e),i=getRarityBadgeHtml(h),g=L&&(L.id||L.name)===(e.id||e.name);I+=`
            <tr class="pc-item-row ${g?"is-active":""}" data-key="${d}">
                <td style="width:70%;">
                    <div class="pc-item-name-cell">
                        <input type="checkbox" class="pc-item-cb" data-key="${d}" data-name="${e.name.replace(/"/g,"&quot;")}" data-weight="${e.weight||0}" data-source="${n}" data-id="${e.id||""}" ${u?"checked":""}>
                        <div class="pc-item-title-wrap">
                            <span class="pc-item-title" title="${e.name}">${e.name}</span>
                            ${n?`<span class="pc-item-source-badge" style="background:${r}; color:#fff;">${o}</span>`:""}
                        </div>
                    </div>
                </td>
                <td style="width:30%; text-align:center;">
                    ${i}
                </td>
            </tr>
        `}c.insertAdjacentHTML("beforeend",I);const S=T;if(T+=b.length,v){const s=w?.isServerSearch?M:A.length;v.textContent=`Showing ${T} of ${s} items`}Array.from(c.querySelectorAll("tr.pc-item-row")).slice(S).forEach((s,e)=>{const n=b[e];if(!n)return;const p=s.dataset.key;s.addEventListener("click",o=>{o.target.classList.contains("pc-item-cb")||z(n,a)});const r=s.querySelector(".pc-item-cb");r&&r.addEventListener("change",()=>{if(window._vttSelectedItemMap||(window._vttSelectedItemMap=new Map),r.checked){const o=V(n,w);window._vttSelectedItemMap.set(p,{name:n.name,weight:n.weight||"0",desc:o,source:n.source||"",itemId:n.id||"",catItem:n})}else window._vttSelectedItemMap.delete(p);updateItemSelectedCount()})}),updateItemSelectedCount()}export function openItemModal(a={}){const{getCurrentChar:c=()=>window.currentChar}=a;if(!c())return;ensureItemModalsExist(a),window._vttSelectedItemMap=new Map,updateItemSelectedCount(),document.getElementById("pc-item-modal")?.classList.remove("vtt-hidden"),document.getElementById("pc-item-overlay")?.classList.remove("vtt-hidden");const y=document.getElementById("pc-item-search");y&&(y.value=m.query||"");const b=document.getElementById("pc-item-tbody");if(b&&(b.innerHTML='<tr><td colspan="2" style="text-align:center; padding:30px; color:var(--color-text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Loading items...</td></tr>'),w)populateItemFilterDropdowns(w.items,w.facets||null),renderItemSearchList(a);else if(typeof window<"u"&&Array.isArray(window.VTT?.sharedItemCatalog)&&window.VTT.sharedItemCatalog.length>0)w={items:window.VTT.sharedItemCatalog,fluffDict:{},ruleDict:{property:{},mastery:{}},isCatalog:!0},populateItemFilterDropdowns(w.items),renderItemSearchList(a);else{const I=window.VTT?.campaignId||window.VTT?.campaignState?.id,S=I?`&campaignId=${encodeURIComponent(I)}`:"";fetch(`/api/items/search?limit=${$}&includeFacets=1${S}`).then(l=>{if(!l.ok)throw new Error(`HTTP ${l.status}`);return l.json()}).then(l=>{if(!l||!Array.isArray(l.items))throw new Error("Invalid search response");w={items:l.items,isServerSearch:!0,total:l.total,facets:l.facets||null,fluffDict:{},ruleDict:{property:{},mastery:{}},isCatalog:!0},M=typeof l.total=="number"?l.total:l.items.length,populateItemFilterDropdowns(w.items,w.facets),renderItemSearchList(a)}).catch(()=>{fetch("/data/items-index.json").then(l=>l.ok?l.json():fetch("/data/items-catalog.json").then(s=>{if(!s.ok)throw new Error(`HTTP ${s.status}`);return s.json()})).then(l=>{typeof window<"u"&&(window.VTT=window.VTT||{},window.VTT.sharedItemCatalog=l),w={items:l,fluffDict:{},ruleDict:{property:{},mastery:{}},isCatalog:!0},populateItemFilterDropdowns(w.items),renderItemSearchList(a)}).catch(()=>{Promise.all([fetch("data/items.json").then(l=>l.json()).catch(()=>({})),fetch("data/items-base.json").then(l=>l.json()).catch(()=>({})),fetch("data/magicvariants.json").then(l=>l.json()).catch(()=>({})),fetch("data/fluff-items.json").then(l=>l.json()).catch(()=>({}))]).then(([l,s,e,n])=>{let p=[];e.magicvariant&&s.baseitem&&e.magicvariant.forEach(i=>{const g=i.requires||[];if(g.length===0)return;s.baseitem.filter(f=>g.some(x=>{for(let E in x)if(E==="type"&&typeof x[E]=="string"){const C=x[E].split("|")[0];if(f.type!==C)return!1}else if(x[E]!==f[E])return!1;return!0})).forEach(f=>{const x=i.inherits&&i.inherits.namePrefix?i.inherits.namePrefix:"",E=i.inherits&&i.inherits.nameSuffix?i.inherits.nameSuffix:"";if(!x&&!E)return;const C=x+f.name+E;p.push({...f,...i.inherits||{},name:C,_isVariant:!0,weight:f.weight||(i.inherits?i.inherits.weight:0),value:i.inherits&&i.inherits.value?i.inherits.value:f.value})})});let r=[...l.item||[],...l.itemGroup||[],...s.baseitem||[],...e.magicvariant||[],...p];const o=new Map;r.forEach(i=>{const g=`${i.name}|${i.source||"unknown"}`;o.has(g)||o.set(g,i)});let d=Array.from(o.values());const u={};n.itemFluff&&n.itemFluff.forEach(i=>{const g=(i.name+(i.source||"")).toLowerCase();if(u[g]=i.entries||[],i._copy&&i._copy.name){const t=(i._copy.name+(i._copy.source||i.source||"")).toLowerCase();!u[g]&&u[t]&&(u[g]=u[t])}});const h={property:{},mastery:{}};s.itemProperty&&s.itemProperty.forEach(i=>{i.entries&&i.abbreviation&&(h.property[i.abbreviation.toLowerCase()]=i.entries)}),s.itemMastery&&s.itemMastery.forEach(i=>{i.entries&&(h.mastery[i.name.toLowerCase()]=i.entries)}),w={items:d,fluffDict:u,ruleDict:h},populateItemFilterDropdowns(w.items),renderItemSearchList(a)}).catch(l=>{const s=document.getElementById("pc-item-tbody");s&&(s.innerHTML=`<tr><td colspan="2" style="color:var(--color-danger); text-align:center; padding:20px;">Error loading items: ${U(l.message)}</td></tr>`)})})})}}
