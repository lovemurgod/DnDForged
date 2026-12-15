export function renderStep4(l){const{bodyEl:n,workingChar:o,candidateClassFeatures:x,candidateRacialTraits:m,candidateBgFeatures:g,optFeatureSections:v,allCandidateAbilities:c,recomputeCandidates:y,updateCountsDisplay:p}=l;n.innerHTML=`
        <!-- Action Controls -->
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px; flex-wrap:wrap; gap:8px;">
            <strong style="color:var(--color-gold-light); font-size:0.95rem;">Features, Background & Traits</strong>
            <div style="display:flex; gap:8px;">
                <button type="button" id="pc-wiz-add-custom-feat-btn" class="btn btn-secondary btn-xs"><i class="fa-solid fa-plus"></i> Add Custom Trait</button>
                <button type="button" id="pc-wiz-feat-all-btn" class="btn btn-secondary btn-xs">Select All</button>
                <button type="button" id="pc-wiz-feat-none-btn" class="btn btn-secondary btn-xs">Deselect All</button>
            </div>
        </div>
        <div id="pc-wiz-custom-feat-form" style="display:none; flex-direction:column; gap:8px; padding:10px; margin-bottom:10px; border-radius:6px; border:1px solid var(--color-border-subtle); background:rgba(0,0,0,0.35);">
            <input type="text" id="pc-wiz-custom-feat-name" placeholder="Feature name (required)" style="width:100%; padding:6px 8px; font-size:0.82rem; background:rgba(0,0,0,0.4); border:1px solid var(--color-border-subtle); color:var(--color-text-primary); border-radius:4px;">
            <textarea id="pc-wiz-custom-feat-desc" placeholder="Feature description (optional)" rows="2" style="width:100%; padding:6px 8px; font-size:0.8rem; background:rgba(0,0,0,0.4); border:1px solid var(--color-border-subtle); color:var(--color-text-primary); border-radius:4px; resize:vertical;"></textarea>
            <div style="display:flex; justify-content:flex-end; gap:6px;">
                <button type="button" id="pc-wiz-custom-feat-cancel" class="btn btn-secondary btn-xs">Cancel</button>
                <button type="button" id="pc-wiz-custom-feat-confirm" class="btn btn-primary btn-xs">Add Trait</button>
            </div>
        </div>

        <!-- Class Features -->
        <div class="builder-section-box">
            <div class="builder-section-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <i class="fa-solid fa-hat-wizard text-gradient-gold"></i>
                    <strong style="font-size:0.95rem; color:var(--color-gold-base);">Class Features</strong>
                    <span class="builder-pill">${x.length} Available</span>
                </div>
                <div style="position:relative; min-width:180px;">
                    <i class="fa-solid fa-search" style="position:absolute; left:8px; top:50%; transform:translateY(-50%); font-size:0.75rem; color:var(--color-text-muted);"></i>
                    <input type="text" class="pc-wiz-feat-search" data-target="pc-wiz-class-feats-list" placeholder="Search class features..." style="width:100%; padding:4px 8px 4px 26px; font-size:0.75rem; background:rgba(0,0,0,0.4); border:1px solid var(--color-border-subtle); color:var(--color-text-primary); border-radius:4px;">
                </div>
            </div>
            <div id="pc-wiz-class-feats-list" style="display:flex; flex-direction:column; gap:8px;">
                ${x.map(e=>`
                    <div class="glass-flat pc-wiz-feat-item" data-text="${(e.name+" "+(e.className||"")+" "+(e.description||"")).toLowerCase()}" style="padding:10px 12px; border-radius:6px; border:1px solid var(--color-border-subtle); display:flex; gap:10px; align-items:flex-start;">
                        <input type="checkbox" class="pc-wiz-feat-chk" data-feat-id="${e.id}" ${e.checked?"checked":""} style="margin-top:4px; accent-color:var(--color-gold-base); cursor:pointer;">
                        <div style="flex:1;">
                            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                                <strong style="color:var(--color-gold-light); font-size:0.9rem;">${e.name}</strong>
                                <span class="builder-pill" style="font-size:0.7rem;">${e.className} Lv ${e.level}</span>
                                ${e.isSubclass?'<span class="badge" style="background:rgba(186,104,200,0.15); border:1px solid rgba(186,104,200,0.4); color:#ba68c8; font-size:0.65rem;">Subclass</span>':""}
                            </div>
                            ${e.subOptions&&e.subOptions.length>0?`
                                <div style="margin-top:6px; display:flex; align-items:center; gap:8px;">
                                    <label style="font-size:0.75rem; color:var(--color-gold-light); font-weight:600;"><i class="fa-solid fa-list-check"></i> Selection:</label>
                                    <select class="pc-wiz-feat-suboption-sel" data-feat-id="${e.id}" style="padding:2px 8px; font-size:0.8rem; background:#1e1e1e; color:#fff; border:1px solid var(--color-border-subtle); border-radius:4px;">
                                        ${e.subOptions.map(t=>`<option value="${t.name}" ${e.subOptionChoice===t.name?"selected":""}>${t.name}</option>`).join("")}
                                    </select>
                                </div>
                            `:""}
                            <div style="font-size:0.8rem; color:var(--color-text-secondary); margin-top:4px; line-height:1.4;">
                                ${(e.description||"").replace(/\n/g,"<br>")}
                            </div>
                        </div>
                    </div>
                `).join("")}
            </div>
        </div>

        <!-- Racial Traits -->
        <div class="builder-section-box">
            <div class="builder-section-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <i class="fa-solid fa-dna text-gradient-gold"></i>
                    <strong style="font-size:0.95rem; color:var(--color-gold-base);">Racial Traits</strong>
                    <span class="builder-pill">${m.length} Available</span>
                </div>
                <div style="position:relative; min-width:180px;">
                    <i class="fa-solid fa-search" style="position:absolute; left:8px; top:50%; transform:translateY(-50%); font-size:0.75rem; color:var(--color-text-muted);"></i>
                    <input type="text" class="pc-wiz-feat-search" data-target="pc-wiz-racial-feats-list" placeholder="Search racial traits..." style="width:100%; padding:4px 8px 4px 26px; font-size:0.75rem; background:rgba(0,0,0,0.4); border:1px solid var(--color-border-subtle); color:var(--color-text-primary); border-radius:4px;">
                </div>
            </div>
            <div id="pc-wiz-racial-feats-list" style="display:flex; flex-direction:column; gap:8px;">
                ${m.map(e=>`
                    <div class="glass-flat pc-wiz-feat-item" data-text="${(e.name+" "+(e.description||"")).toLowerCase()}" style="padding:10px 12px; border-radius:6px; border:1px solid var(--color-border-subtle); display:flex; gap:10px; align-items:flex-start;">
                        <input type="checkbox" class="pc-wiz-feat-chk" data-feat-id="${e.id}" ${e.checked?"checked":""} style="margin-top:4px; accent-color:var(--color-gold-base); cursor:pointer;">
                        <div style="flex:1;">
                            <strong style="color:var(--color-gold-light); font-size:0.9rem;">${e.name}</strong>
                            <div style="font-size:0.8rem; color:var(--color-text-secondary); margin-top:4px; line-height:1.4;">
                                ${(e.description||"").replace(/\n/g,"<br>")}
                            </div>
                        </div>
                    </div>
                `).join("")}
            </div>
        </div>

        <!-- Background Features -->
        ${g.length>0?`
            <div class="builder-section-box">
                <div class="builder-section-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <i class="fa-solid fa-book-atlas text-gradient-gold"></i>
                        <strong style="font-size:0.95rem; color:var(--color-gold-base);">Background Features</strong>
                        <span class="builder-pill">${g.length} Available</span>
                    </div>
                    <div style="position:relative; min-width:180px;">
                        <i class="fa-solid fa-search" style="position:absolute; left:8px; top:50%; transform:translateY(-50%); font-size:0.75rem; color:var(--color-text-muted);"></i>
                        <input type="text" class="pc-wiz-feat-search" data-target="pc-wiz-bg-feats-list" placeholder="Search background features..." style="width:100%; padding:4px 8px 4px 26px; font-size:0.75rem; background:rgba(0,0,0,0.4); border:1px solid var(--color-border-subtle); color:var(--color-text-primary); border-radius:4px;">
                    </div>
                </div>
                <div id="pc-wiz-bg-feats-list" style="display:flex; flex-direction:column; gap:8px;">
                    ${g.map(e=>`
                        <div class="glass-flat pc-wiz-feat-item" data-text="${(e.name+" "+(e.description||"")).toLowerCase()}" style="padding:10px 12px; border-radius:6px; border:1px solid var(--color-border-subtle); display:flex; gap:10px; align-items:flex-start;">
                            <input type="checkbox" class="pc-wiz-feat-chk" data-feat-id="${e.id}" ${e.checked?"checked":""} style="margin-top:4px; accent-color:var(--color-gold-base); cursor:pointer;">
                            <div style="flex:1;">
                                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                                    <strong style="color:var(--color-gold-light); font-size:0.9rem;">${e.name}</strong>
                                    <span class="builder-pill" style="font-size:0.7rem;">Background: ${o.background||"Selected"}</span>
                                </div>
                                <div style="font-size:0.8rem; color:var(--color-text-secondary); margin-top:4px; line-height:1.4;">
                                    ${(e.description||"").replace(/\n/g,"<br>")}
                                </div>
                            </div>
                        </div>
                    `).join("")}
                </div>
            </div>
        `:""}

        <!-- Optional Features & Specializations -->
        ${v.map((e,t)=>`
            <div class="builder-section-box">
                <div class="builder-section-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <i class="fa-solid fa-wand-magic text-gradient-gold"></i>
                        <strong style="font-size:0.95rem; color:var(--color-gold-base);">${e.className} Specializations & Options</strong>
                        <span class="builder-pill">${e.features.length} Available</span>
                    </div>
                    <div style="position:relative; min-width:180px;">
                        <i class="fa-solid fa-search" style="position:absolute; left:8px; top:50%; transform:translateY(-50%); font-size:0.75rem; color:var(--color-text-muted);"></i>
                        <input type="text" class="pc-wiz-feat-search" data-target="pc-wiz-opt-feats-${t}" placeholder="Search ${e.className} options..." style="width:100%; padding:4px 8px 4px 26px; font-size:0.75rem; background:rgba(0,0,0,0.4); border:1px solid var(--color-border-subtle); color:var(--color-text-primary); border-radius:4px;">
                    </div>
                </div>
                <div style="font-size:0.8rem; color:var(--color-text-secondary); margin-bottom:8px;">
                    Optional class features, eldritch invocations, maneuvers, infusions, metamagic or fighting styles unlocked by your ${e.className} levels.
                </div>
                <div id="pc-wiz-opt-feats-${t}" style="display:flex; flex-direction:column; gap:8px; max-height:280px; overflow-y:auto;" class="scroll-styled">
                    ${e.features.map(a=>`
                        <div class="glass-flat pc-wiz-feat-item" data-text="${(a.name+" "+(a.prerequisite||"")+" "+(a.description||"")).toLowerCase()}" style="padding:8px 12px; border-radius:6px; border:1px solid var(--color-border-subtle); display:flex; gap:10px; align-items:flex-start;">
                            <input type="checkbox" class="pc-wiz-feat-chk" data-feat-id="${a.id}" ${a.checked?"checked":""} style="margin-top:4px; accent-color:var(--color-gold-base); cursor:pointer;">
                            <div style="flex:1;">
                                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                                    <strong style="color:var(--color-gold-light); font-size:0.85rem;">${a.name}</strong>
                                    ${a.prerequisite?`<span class="badge" style="font-size:0.65rem; background:rgba(255,255,255,0.08);">${a.prerequisite}</span>`:""}
                                </div>
                                <div style="font-size:0.75rem; color:var(--color-text-secondary); margin-top:2px; line-height:1.35;">
                                    ${(a.description||"").replace(/\n/g,"<br>")}
                                </div>
                            </div>
                        </div>
                    `).join("")}
                </div>
            </div>
        `).join("")}

        <!-- Custom Added Features -->
        ${o.customFeatures.length>0?`
            <div class="builder-section-box">
                <div class="builder-section-header">
                    <strong style="font-size:0.95rem; color:var(--color-gold-base);">Custom / Homebrew Features</strong>
                </div>
                <div style="display:flex; flex-direction:column; gap:8px;">
                    ${o.customFeatures.map((e,t)=>`
                        <div class="glass-flat" style="padding:10px 12px; border-radius:6px; border:1px solid var(--color-border-subtle); display:flex; justify-content:space-between; align-items:flex-start;">
                            <div>
                                <strong style="color:var(--color-gold-light); font-size:0.9rem;">${e.name}</strong>
                                <div style="font-size:0.8rem; color:var(--color-text-secondary); margin-top:4px;">${e.description}</div>
                            </div>
                            <button type="button" class="btn btn-danger btn-xxs pc-wiz-del-custom-feat" data-idx="${t}"><i class="fa-solid fa-trash"></i></button>
                        </div>
                    `).join("")}
                </div>
            </div>
        `:""}
    `,n.querySelectorAll(".pc-wiz-feat-search").forEach(e=>{e.addEventListener("input",t=>{const a=t.target.dataset.target,i=(t.target.value||"").toLowerCase().trim(),s=document.getElementById(a);s&&s.querySelectorAll(".pc-wiz-feat-item").forEach(r=>{const b=r.dataset.text||"";r.style.display=!i||b.includes(i)?"flex":"none"})})}),n.querySelectorAll(".pc-wiz-feat-suboption-sel").forEach(e=>{e.addEventListener("change",t=>{const a=t.target.dataset.featId,i=t.target.value;o.featureSubChoices=o.featureSubChoices||{},o.featureSubChoices[a]=i;const s=x.find(r=>r.id===a);if(s&&s.subOptions){s.subOptionChoice=i;const r=s.subOptions.find(b=>b.name===i);r&&(s.description=(s.baseDescription||"")+`

**`+r.name+":** "+(r.description||""))}renderStep4(l)})}),n.querySelectorAll(".pc-wiz-feat-chk").forEach(e=>{e.addEventListener("change",t=>{const a=t.target.dataset.featId,i=c.find(s=>s.id===a);i&&(i.checked=t.target.checked),p()})}),document.getElementById("pc-wiz-feat-all-btn")?.addEventListener("click",()=>{c.forEach(e=>e.checked=!0),renderStep4(l),p()}),document.getElementById("pc-wiz-feat-none-btn")?.addEventListener("click",()=>{c.forEach(e=>e.checked=!1),renderStep4(l),p()});const d=document.getElementById("pc-wiz-custom-feat-form"),u=document.getElementById("pc-wiz-custom-feat-name"),f=document.getElementById("pc-wiz-custom-feat-desc");document.getElementById("pc-wiz-add-custom-feat-btn")?.addEventListener("click",()=>{d&&(d.style.display=d.style.display==="none"?"flex":"none",d.style.display==="flex"&&u?.focus())}),document.getElementById("pc-wiz-custom-feat-cancel")?.addEventListener("click",()=>{d&&(d.style.display="none"),u&&(u.value=""),f&&(f.value="")}),document.getElementById("pc-wiz-custom-feat-confirm")?.addEventListener("click",()=>{const e=(u?.value||"").trim();if(!e)return;const t=(f?.value||"").trim(),a={id:"custom_f_"+Date.now(),name:e,description:t,actionType:"passive",category:"Custom Features",checked:!0};o.customFeatures.push(a),c.push(a),renderStep4(l),p()}),n.querySelectorAll(".pc-wiz-del-custom-feat").forEach(e=>{e.addEventListener("click",t=>{const a=parseInt(t.currentTarget.dataset.idx);o.customFeatures.splice(a,1),y().then(()=>renderStep4(l))})})}
