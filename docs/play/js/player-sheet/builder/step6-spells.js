export function renderStep6(h){const{bodyEl:d,classSpellSections:p,candidateInnateSpells:u,candidateBgExpandedSpells:f=[],asiTiers:$=[],builderCache:w,userSelectedSpellMap:v,updateCountsDisplay:x}=h,n=[];if(($||[]).forEach(e=>{if(e.choice==="feat"&&e.selectedFeatId){const l=(w?.feats||[]).find(r=>{const a=`${r.id||r.name.replace(/\W+/g,"_").toLowerCase()}::${r.source||"PHB"}`,i=r.id||r.name.replace(/\W+/g,"_").toLowerCase();return a===e.selectedFeatId||i===e.selectedFeatId||(r.id||r.name)===e.selectedFeatId||(r.name||"").toLowerCase()===e.selectedFeatId.toLowerCase()}),t=l?l.name:"Feat",s=e.featSubChoices||{};/fey[- ]touched/i.test(t)?(n.push({name:"Misty Step",level:2,origin:t}),s.spell1&&n.push({name:s.spell1,level:1,origin:t})):/shadow[- ]touched/i.test(t)?(n.push({name:"Invisibility",level:2,origin:t}),s.spell1&&n.push({name:s.spell1,level:1,origin:t})):/magic initiate/i.test(t)||/strixhaven initiate/i.test(t)||/initiate of high sorcery/i.test(t)?(s.cantrip1&&n.push({name:s.cantrip1,level:0,origin:t}),s.cantrip2&&n.push({name:s.cantrip2,level:0,origin:t}),s.spell1&&n.push({name:s.spell1,level:1,origin:t})):/artificer initiate/i.test(t)?(s.cantrip1&&n.push({name:s.cantrip1,level:0,origin:t}),s.spell1&&n.push({name:s.spell1,level:1,origin:t})):/spell sniper/i.test(t)||/scion of the outer planes/i.test(t)?s.cantrip1&&n.push({name:s.cantrip1,level:0,origin:t}):/rune shaper/i.test(t)&&(n.push({name:"Comprehend Languages",level:1,origin:t}),s.spell1&&n.push({name:s.spell1,level:1,origin:t}),s.spell2&&n.push({name:s.spell2,level:1,origin:t}))}}),!(p.length>0||u.length>0||f.length>0||n.length>0)){d.innerHTML=`
            <div class="builder-section-box" style="text-align:center; padding:30px 20px;">
                <i class="fa-solid fa-wand-magic-sparkles" style="font-size:2rem; color:var(--color-gold-base); margin-bottom:12px; opacity:0.6;"></i>
                <h4 style="color:var(--color-gold-light); margin:0 0 6px 0;">No Spells or Spellcasting Classes</h4>
                <div style="font-size:0.85rem; color:var(--color-text-muted); max-width:480px; margin:0 auto;">
                    Your current character classes, species, feats, and background do not grant spellcasting progression or innate spells. You can add spellcasting classes in Step 1, select a spellcasting feat in Step 6, or manage spells on the sheet later.
                </div>
            </div>
        `;return}d.innerHTML=`
        <!-- Species & Innate Magic -->
        ${u.length>0?`
            <div class="builder-section-box">
                <div class="builder-section-header">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <i class="fa-solid fa-sparkles text-gradient-gold"></i>
                        <strong style="font-size:0.95rem; color:var(--color-gold-base);">Species & Innate Magic</strong>
                        <span class="builder-pill" style="color:#81c784;">Auto-Granted (${u.length})</span>
                    </div>
                </div>
                <div style="display:flex; flex-direction:column; gap:6px;">
                    ${u.map(e=>{const l=e.name||e.spell?.name||"Unknown Spell",t=e.level!==void 0&&e.level!==null?e.level:e.spell?.level||0,s=e.originName||e.sourceLabel||e.source||"Innate",r=e.school||e.spell?.school||"",a=e.time||e.spell?.time||"1 Action",i=e.range||e.spell?.range||"Self";return`
                            <div class="pc-wiz-spell-card" style="padding:8px 12px; border-radius:6px; border:1px solid var(--color-border-subtle); background:rgba(22,22,28,0.85); contain: content; display:flex; justify-content:space-between; align-items:center;">
                                <div style="display:flex; align-items:center; gap:10px;">
                                    <i class="fa-solid fa-check-circle" style="color:var(--color-gold-base);"></i>
                                    <strong style="color:var(--color-gold-light); font-size:0.85rem;">${l}</strong>
                                    <span class="badge" style="background:rgba(255,255,255,0.08); font-size:0.7rem; padding:1px 6px;">${t===0?"Cantrip":"Lvl "+t}</span>
                                    <span class="badge" style="background:rgba(212,175,55,0.15); color:var(--color-gold-base); border:1px solid var(--color-gold-base); font-size:0.7rem; padding:1px 6px;">${s}</span>
                                    ${r?`<span style="font-size:0.75rem; color:var(--color-text-muted);">${r}</span>`:""}
                                </div>
                                <span style="font-size:0.75rem; color:var(--color-text-muted);">${a} &bull; ${i}</span>
                            </div>
                        `}).join("")}
                </div>
            </div>
        `:""}

        <!-- Feat Granted Magic -->
        ${n.length>0?`
            <div class="builder-section-box">
                <div class="builder-section-header">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <i class="fa-solid fa-award text-gradient-gold"></i>
                        <strong style="font-size:0.95rem; color:var(--color-gold-base);">Feat Granted Magic</strong>
                        <span class="builder-pill" style="color:#c084fc;">Configured in Feats (${n.length})</span>
                    </div>
                </div>
                <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(260px, 1fr)); gap:6px;">
                    ${n.map(e=>`
                        <div class="pc-wiz-spell-card" style="padding:8px 12px; border-radius:6px; border:1px solid rgba(192,132,252,0.3); background:rgba(22,22,28,0.85); contain: content; display:flex; justify-content:space-between; align-items:center;">
                            <div style="display:flex; align-items:center; gap:8px;">
                                <i class="fa-solid fa-wand-sparkles" style="color:#c084fc;"></i>
                                <strong style="color:var(--color-text-primary); font-size:0.85rem;">${e.name}</strong>
                                <span class="badge" style="background:rgba(255,255,255,0.08); font-size:0.7rem; padding:1px 6px;">${e.level===0?"Cantrip":"Lvl "+e.level}</span>
                            </div>
                            <span class="badge" style="background:rgba(192,132,252,0.15); color:#c084fc; font-size:0.7rem; padding:1px 6px;">${e.origin}</span>
                        </div>
                    `).join("")}
                </div>
            </div>
        `:""}

        <!-- Background Guild & College Expanded Spells Checklist -->
        ${f.length>0?`
            <div class="builder-section-box">
                <div class="builder-section-header">
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <i class="fa-solid fa-scroll text-gradient-gold"></i>
                        <strong style="font-size:0.95rem; color:var(--color-gold-base);">Background Guild & College Spells</strong>
                        <span id="pc-wiz-bg-spells-pill" class="builder-pill" style="color:#38bdf8;">
                            Selected: ${f.filter(e=>e.checked).length} / ${f.length}
                        </span>
                    </div>
                </div>
                <div style="font-size:0.8rem; color:var(--color-text-muted); margin-bottom:10px;">
                    These spells are added to your spell repertoire by your background. Toggle the spells you wish to have prepared or known.
                </div>
                <div class="pc-wiz-bg-spells-container" style="display:grid; grid-template-columns:repeat(auto-fill, minmax(280px, 1fr)); gap:8px;">
                    ${f.map((e,l)=>`
                        <div class="pc-wiz-spell-card ${e.checked?"is-selected":""}" style="padding:8px 10px; border-radius:6px; border:1px solid ${e.checked?"var(--color-gold-base)":"var(--color-border-subtle)"}; background:${e.checked?"rgba(212,175,55,0.12)":"rgba(22,22,28,0.85)"}; contain: content; display:flex; flex-direction:column; gap:4px;">
                            <div style="display:flex; justify-content:space-between; align-items:center;">
                                <label style="display:flex; align-items:center; gap:8px; cursor:pointer; flex:1; min-width:0;">
                                    <input type="checkbox" class="pc-wiz-bg-spell-chk" data-idx="${l}" ${e.checked?"checked":""}>
                                    <strong style="font-size:0.85rem; color:var(--color-gold-light); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${e.name}</strong>
                                </label>
                                <span class="badge" style="background:rgba(255,255,255,0.08); font-size:0.7rem; padding:1px 6px;">${e.level===0?"Cantrip":"Lvl "+e.level}</span>
                                <span class="badge" style="background:rgba(56,189,248,0.15); color:#38bdf8; font-size:0.7rem; padding:1px 6px;">${e.originName||"Background"}</span>
                            </div>
                            <div style="font-size:0.75rem; color:var(--color-text-muted); display:flex; justify-content:space-between;">
                                <span>${e.school||"Magic"}</span>
                                <span>${e.time||"1 action"} &bull; ${e.range||"Self"}</span>
                            </div>
                        </div>
                    `).join("")}
                </div>
            </div>
        `:""}

        <!-- Class Spellcasting Progression -->
        ${p.length===0?`
            <div class="builder-section-box" style="text-align:center; padding:20px;">
                <i class="fa-solid fa-wand-magic-sparkles" style="font-size:1.8rem; color:var(--color-gold-base); margin-bottom:8px; opacity:0.6;"></i>
                <h4 style="color:var(--color-gold-light); margin:0 0 6px 0;">No Class Spellcasting Progression</h4>
                <div style="font-size:0.85rem; color:var(--color-text-muted); max-width:480px; margin:0 auto;">
                    Your current character classes do not prepare or learn spells from a class list. The innate species, feat, or background spells above will be imported automatically.
                </div>
            </div>
        `:p.map((e,l)=>{const t=e.spells.filter(o=>o.isCantrip&&o.checked).length,s=e.spells.filter(o=>!o.isCantrip&&o.checked).length,r=t>e.maxCantrips,a=s>e.maxSpells,i=e.casterType==="prepared"||e.isPrepared,g=e.casterType==="wizard"||e.isWizard;let c=`Spells Known: ${s} / ${e.maxSpells}${a?" (Over Limit)":""}`,b=`color:${a?"#ffb74d":"#4fc3f7"}; ${a?"border:1px solid #ffb74d; background:rgba(255,183,77,0.15);":""}`;if(i)c=`Eligible Spells to Import: ${s} selected (All eligible available. Daily prep on sheet)`,b="color:#4fc3f7;";else if(g){const o=s>e.maxSpells;c=`Spellbook Capacity: ${s} / ${e.maxSpells}${o?" (Extra Inscribed)":""}`,b=`color:${o?"#ffb74d":"#4fc3f7"}; ${o?"border:1px solid #ffb74d; background:rgba(255,183,77,0.15);":""}`}const k=e.spells.filter(o=>!(e.searchFilter&&!o.name.toLowerCase().includes(e.searchFilter.toLowerCase())||e.levelFilter==="cantrip"&&o.level!==0||e.levelFilter!=="all"&&e.levelFilter!=="cantrip"&&o.level!==parseInt(e.levelFilter)||e.schoolFilter!=="all"&&(o.school||"").toLowerCase()!==(e.schoolFilter||"").toLowerCase()));return`
                <div class="builder-section-box">
                    <div class="builder-section-header">
                        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; flex:1;">
                            <i class="fa-solid fa-wand-magic-sparkles text-gradient-gold"></i>
                            <strong style="font-size:0.95rem; color:var(--color-gold-base);">${e.className} Spells</strong>
                            <span id="pc-wiz-sec-cantrips-${l}" class="builder-pill" style="color:${r?"#ffb74d":"#ba68c8"}; ${r?"border:1px solid #ffb74d; background:rgba(255,183,77,0.15);":""}">
                                Cantrips: ${t} / ${e.maxCantrips}${r?" (Over Limit)":""}
                            </span>
                            <span id="pc-wiz-sec-spells-${l}" class="builder-pill" style="${b}">
                                ${c}
                            </span>
                            ${i?'<span class="badge" style="background:rgba(46,204,113,0.15); color:#2ecc71; border:1px solid rgba(46,204,113,0.4); font-size:0.7rem; padding:1px 6px;">Divine / Primal List &bull; All Eligible Selected</span>':""}
                        </div>
                        <div style="display:flex; gap:6px; margin-left:auto;">
                            <button type="button" class="btn btn-secondary btn-xxs pc-wiz-sp-select-all" data-sec="${l}"><i class="fa-solid fa-check-double"></i> Select All</button>
                            <button type="button" class="btn btn-secondary btn-xxs pc-wiz-sp-deselect-all" data-sec="${l}"><i class="fa-solid fa-xmark"></i> Deselect All</button>
                        </div>
                    </div>

                    <!-- Filter Bar -->
                    <div style="display:flex; gap:8px; margin-bottom:12px; flex-wrap:wrap;">
                        <input type="text" class="pc-wiz-sp-search" data-sec="${l}" placeholder="Search spells..." value="${e.searchFilter||""}" style="flex:2; min-width:140px; padding:6px 10px; font-size:0.8rem; background:rgba(0,0,0,0.4); border:1px solid var(--color-border-subtle); color:var(--color-text-primary); border-radius:4px;">
                        <select class="pc-wiz-sp-lvl-filter" data-sec="${l}" style="flex:1; min-width:110px; padding:6px; font-size:0.8rem; background:rgba(0,0,0,0.4); border:1px solid var(--color-border-subtle); color:var(--color-text-primary); border-radius:4px;">
                            <option value="all" ${e.levelFilter==="all"?"selected":""}>All Levels</option>
                            <option value="cantrip" ${e.levelFilter==="cantrip"?"selected":""}>Cantrips</option>
                            ${Array.from({length:Math.max(0,parseInt(e.maxSlot)||0)},(o,S)=>S+1).map(o=>`
                                <option value="${o}" ${e.levelFilter===String(o)?"selected":""}>Level ${o}</option>
                            `).join("")}
                        </select>
                    </div>

                    <!-- Spell Cards Grid -->
                    <div class="pc-wiz-spells-container" data-sec="${l}" style="display:grid; grid-template-columns:repeat(auto-fill, minmax(280px, 1fr)); gap:8px;">
                        ${k.map(o=>`
                            <div class="pc-wiz-spell-card ${o.checked?"is-selected":""}" data-name="${(o.name||"").toLowerCase()}" data-school="${(o.school||"").toLowerCase()}" data-level="${o.level}" style="padding:8px 10px; border-radius:6px; border:1px solid ${o.checked?"var(--color-gold-base)":"var(--color-border-subtle)"}; background:${o.checked?"rgba(212,175,55,0.12)":"rgba(22,22,28,0.85)"}; contain: content; display:flex; flex-direction:column; gap:4px;">
                                <div style="display:flex; justify-content:space-between; align-items:center;">
                                    <label style="display:flex; align-items:center; gap:8px; cursor:pointer; flex:1; min-width:0;">
                                        <input type="checkbox" class="pc-wiz-spell-chk" data-sec="${l}" data-spell-id="${o.id}" ${o.checked?"checked":""}>
                                        <strong style="font-size:0.85rem; color:var(--color-gold-light); overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${o.name}</strong>
                                    </label>
                                    <span class="badge" style="background:rgba(255,255,255,0.08); font-size:0.7rem; padding:1px 6px;">${o.level===0?"Cantrip":"Lvl "+o.level}</span>
                                </div>
                                <div style="font-size:0.75rem; color:var(--color-text-muted); display:flex; justify-content:space-between;">
                                    <span>${o.school||"Magic"}</span>
                                    <span>${o.time||"1 action"} &bull; ${o.range||"Self"}</span>
                                </div>
                            </div>
                        `).join("")}
                    </div>
                </div>
            `}).join("")}
    `;function y(e){const l=p[e];if(!l)return;const t=(l.searchFilter||"").toLowerCase().trim(),s=l.levelFilter||"all",r=d.querySelector(`.pc-wiz-spells-container[data-sec="${e}"]`);r&&r.querySelectorAll(".pc-wiz-spell-card").forEach(a=>{const i=a.dataset.name||"",g=a.dataset.school||"",c=parseInt(a.dataset.level)||0;let b=!0;t&&!i.includes(t)&&!g.includes(t)&&(b=!1),s==="cantrip"&&c!==0&&(b=!1),s!=="all"&&s!=="cantrip"&&c!==parseInt(s)&&(b=!1),a.style.display=b?"flex":"none"})}d.querySelectorAll(".pc-wiz-sp-search").forEach(e=>{e.addEventListener("input",l=>{const t=parseInt(l.target.dataset.sec);p[t].searchFilter=l.target.value,y(t)})});function m(e){const l=p[e];if(!l)return;const t=l.spells.filter(i=>i.isCantrip&&i.checked).length,s=l.spells.filter(i=>!i.isCantrip&&i.checked).length,r=document.getElementById(`pc-wiz-sec-cantrips-${e}`);if(r){const i=t>l.maxCantrips;r.style.color=i?"#ffb74d":"#ba68c8",r.style.border=i?"1px solid #ffb74d":"",r.style.background=i?"rgba(255,183,77,0.15)":"",r.textContent=`Cantrips: ${t} / ${l.maxCantrips}${i?" (Over Limit)":""}`}const a=document.getElementById(`pc-wiz-sec-spells-${e}`);if(a){const i=l.casterType==="prepared"||l.isPrepared,g=l.casterType==="wizard"||l.isWizard;if(i)a.style.color="#4fc3f7",a.style.border="",a.style.background="",a.textContent=`Eligible Spells to Import: ${s} selected (All eligible available. Daily prep on sheet)`;else if(g){const c=s>l.maxSpells;a.style.color=c?"#ffb74d":"#4fc3f7",a.style.border=c?"1px solid #ffb74d":"",a.style.background=c?"rgba(255,183,77,0.15)":"",a.textContent=`Spellbook Capacity: ${s} / ${l.maxSpells}${c?" (Extra Inscribed)":""}`}else{const c=s>l.maxSpells;a.style.color=c?"#ffb74d":"#4fc3f7",a.style.border=c?"1px solid #ffb74d":"",a.style.background=c?"rgba(255,183,77,0.15)":"",a.textContent=`Spells Known: ${s} / ${l.maxSpells}${c?" (Over Limit)":""}`}}x()}d.querySelectorAll(".pc-wiz-sp-select-all").forEach(e=>{e.addEventListener("click",l=>{const t=parseInt(l.currentTarget.dataset.sec),s=p[t];if(!s)return;s.spells.forEach(a=>{a.checked=!0,a.name&&v.set(a.name.toLowerCase().trim(),!0)});const r=d.querySelector(`.pc-wiz-spells-container[data-sec="${t}"]`);r&&r.querySelectorAll(".pc-wiz-spell-card").forEach(a=>{const i=a.querySelector(".pc-wiz-spell-chk");i&&(i.checked=!0),a.classList.add("is-selected"),a.style.borderColor="var(--color-gold-base)",a.style.background="rgba(212,175,55,0.12)"}),m(t)})}),d.querySelectorAll(".pc-wiz-sp-deselect-all").forEach(e=>{e.addEventListener("click",l=>{const t=parseInt(l.currentTarget.dataset.sec),s=p[t];if(!s)return;s.spells.forEach(a=>{a.checked=!1,a.name&&v.set(a.name.toLowerCase().trim(),!1)});const r=d.querySelector(`.pc-wiz-spells-container[data-sec="${t}"]`);r&&r.querySelectorAll(".pc-wiz-spell-card").forEach(a=>{const i=a.querySelector(".pc-wiz-spell-chk");i&&(i.checked=!1),a.classList.remove("is-selected"),a.style.borderColor="var(--color-border-subtle)",a.style.background="rgba(22,22,28,0.85)"}),m(t)})}),d.querySelectorAll(".pc-wiz-sp-lvl-filter").forEach(e=>{e.addEventListener("change",l=>{const t=parseInt(l.target.dataset.sec);p[t].levelFilter=l.target.value,y(t)})}),d.querySelectorAll(".pc-wiz-spell-chk").forEach(e=>{e.addEventListener("change",l=>{const t=parseInt(l.target.dataset.sec),s=l.target.dataset.spellId,r=p[t];if(!r)return;const a=r.spells.find(g=>g.id===s);a&&(a.checked=l.target.checked,a.name&&v.set(a.name.toLowerCase().trim(),e.checked));const i=l.target.closest(".pc-wiz-spell-card");i&&(l.target.checked?(i.classList.add("is-selected"),i.style.borderColor="var(--color-gold-base)",i.style.background="rgba(212,175,55,0.12)"):(i.classList.remove("is-selected"),i.style.borderColor="var(--color-border-subtle)",i.style.background="rgba(22,22,28,0.85)")),m(t)})}),d.querySelectorAll(".pc-wiz-bg-spell-chk").forEach(e=>{e.addEventListener("change",l=>{const t=parseInt(l.target.dataset.idx),s=f[t];s&&(s.checked=l.target.checked,s.name&&v.set(s.name.toLowerCase().trim(),e.checked));const r=l.target.closest(".pc-wiz-spell-card");r&&(l.target.checked?(r.classList.add("is-selected"),r.style.borderColor="var(--color-gold-base)",r.style.background="rgba(212,175,55,0.12)"):(r.classList.remove("is-selected"),r.style.borderColor="var(--color-border-subtle)",r.style.background="rgba(22,22,28,0.85)"));const a=document.getElementById("pc-wiz-bg-spells-pill");if(a){const i=f.filter(g=>g.checked).length;a.textContent=`Selected: ${i} / ${f.length}`}x()})})}export const renderStepSpells=renderStep6,renderStep7=renderStep6;
