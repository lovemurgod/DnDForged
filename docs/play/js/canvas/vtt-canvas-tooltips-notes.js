import{CONDITION_ICONS as M}from"./tokens/vtt-canvas-token-rollers.js?v=mxbxoin4";import{escapeHtml as k}from"../vtt-utils.js?v=mxbxoin4";export function injectGmTooltipStyles(t=typeof document<"u"?document:null){if(!t||t.getElementById("vtt-gm-tooltip-styles"))return;const r=t.createElement("style");r.id="vtt-gm-tooltip-styles",r.textContent=`
        #vtt-gm-token-tooltip {
            position: fixed;
            z-index: 99999;
            width: 232px;
            background: rgba(12, 15, 24, 0.96);
            border: 1px solid rgba(212, 175, 55, 0.38);
            border-radius: 10px;
            box-shadow: 0 10px 36px rgba(0,0,0,0.80), 0 0 0 1px rgba(255,255,255,0.04) inset;
            font-family: var(--font-primary, 'Inter', sans-serif);
            font-size: 12px;
            color: var(--color-text-primary, #e8e8ec);
            pointer-events: none;
            user-select: none;
            padding: 10px 12px 11px;
            display: flex;
            flex-direction: column;
            gap: 8px;
            backdrop-filter: blur(8px);
            transition: opacity 0.1s ease;
        }
        #vtt-gm-token-tooltip .gm-tip-header {
            display: flex;
            align-items: center;
            gap: 7px;
            font-weight: 700;
            font-size: 13px;
            color: #d4af37;
            border-bottom: 1px solid rgba(212, 175, 55, 0.20);
            padding-bottom: 6px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        #vtt-gm-token-tooltip .gm-tip-row-primary {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 6px;
        }
        #vtt-gm-token-tooltip .gm-tip-row-passives {
            display: grid;
            grid-template-columns: 1fr 1fr 1fr;
            gap: 4px;
            border-top: 1px solid rgba(255, 255, 255, 0.06);
            padding-top: 6px;
        }
        #vtt-gm-token-tooltip .gm-tip-stat {
            background: rgba(255, 255, 255, 0.04);
            border: 1px solid rgba(255, 255, 255, 0.07);
            border-radius: 6px;
            padding: 4px 6px;
            text-align: center;
        }
        #vtt-gm-token-tooltip .gm-tip-stat-label {
            font-size: 9px;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: #8a90a0;
            margin-bottom: 1px;
        }
        #vtt-gm-token-tooltip .gm-tip-stat-value {
            font-size: 15px;
            font-weight: 700;
            color: #fff;
            line-height: 1.1;
        }
        #vtt-gm-token-tooltip .gm-tip-stat-value.sm {
            font-size: 11px;
            font-weight: 600;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        #vtt-gm-token-tooltip .gm-tip-stat-value.na {
            color: #555c70;
            font-weight: 400;
        }
        #vtt-gm-token-tooltip .gm-tip-conditions {
            border-top: 1px solid rgba(255, 255, 255, 0.06);
            padding-top: 5px;
        }
        #vtt-gm-token-tooltip .gm-tip-cond-label {
            font-size: 9px;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.5px;
            color: #8a90a0;
            margin-bottom: 4px;
        }
        #vtt-gm-token-tooltip .gm-tip-cond-pills {
            display: flex;
            flex-wrap: wrap;
            gap: 4px;
        }
        #vtt-gm-token-tooltip .gm-tip-cond-pill {
            background: rgba(231, 76, 60, 0.15);
            border: 1px solid rgba(231, 76, 60, 0.35);
            border-radius: 4px;
            padding: 2px 5px;
            font-size: 10px;
            font-weight: 600;
            color: #e74c3c;
            display: flex;
            align-items: center;
            gap: 3px;
        }
    `,t.head.appendChild(r)}export function getResolvedCreatureMonsterData(t,r={}){if(!t)return null;if(t.monsterData)return t.monsterData;const e=r.campaignState||(typeof window<"u"?window.VTT?.campaignState:null),o=t.characterId||t.sourceCharacterId;if(o&&e?.characters){const n=e.characters[o];if(n?.monsterData)return n.monsterData}return null}export function getTokenAC(t,r={}){if(!t)return null;if(t.ac!==void 0&&t.ac!==null&&t.ac!==""&&!isNaN(parseInt(t.ac,10)))return parseInt(t.ac,10);const e=getResolvedCreatureMonsterData(t,r);if(e){if(e.primaryAc!==void 0&&e.primaryAc!==null&&e.primaryAc!==""&&!isNaN(parseInt(e.primaryAc,10)))return parseInt(e.primaryAc,10);if(typeof e.ac=="number")return e.ac;if(typeof e.ac=="string"&&!isNaN(parseInt(e.ac,10)))return parseInt(e.ac,10);if(Array.isArray(e.ac)&&e.ac.length>0){const i=e.ac[0];if(typeof i=="object"&&i!==null){const s=i.ac??i.value??null;if(s!==null&&!isNaN(parseInt(s,10)))return parseInt(s,10)}if(typeof i=="number")return i;if(typeof i=="string"&&!isNaN(parseInt(i,10)))return parseInt(i,10)}}const o=r.campaignState||(typeof window<"u"?window.VTT?.campaignState:null),n=t.characterId||t.sourceCharacterId;if(n&&o?.characters){const i=o.characters[n];if(i){let s=i.baseAc!==void 0&&i.baseAc!==null?parseInt(i.baseAc,10):parseInt(i.ac,10)||10;const a=parseInt(i.acMod,10)||0;let d=0;Array.isArray(i.acToggles)&&i.acToggles.filter(l=>l&&l.enabled).forEach(l=>{if(l.formula){const p=String(l.formula).trim().match(/[+-]?\s*\d+/g);p&&(d+=p.reduce((f,v)=>f+(parseInt(v.replace(/\s+/g,""),10)||0),0))}else typeof l.bonus=="number"&&(d+=l.bonus)});const c=Math.max(1,s+a+d);if(!isNaN(c))return c}if(i?.ac!==void 0&&i.ac!==null&&i.ac!==""&&!isNaN(parseInt(i.ac,10)))return parseInt(i.ac,10)}return null}export function getTokenSpeed(t,r={}){if(!t)return null;let e=null;const o=getResolvedCreatureMonsterData(t,r),n=r.campaignState||(typeof window<"u"?window.VTT?.campaignState:null);if(o?.speed!==void 0&&o.speed!==null)e=o.speed;else if(t.characterId&&n?.characters){const i=n.characters[t.characterId];i?.speed!==void 0&&i.speed!==null&&i.speed!==""&&(e=i.speed)}else t.speed!==void 0&&t.speed!==null&&t.speed!==""&&(e=t.speed);if(!e)return null;if(typeof e=="number")return`${e} ft.`;if(typeof e=="string")return e.includes("ft")?e:`${e} ft.`;if(typeof e=="object"){const i=[];if(e.walk!==void 0&&e.walk!==null){const s=typeof e.walk=="object"?e.walk.number:e.walk;s&&i.push(`${s} ft.`)}return["fly","swim","climb","burrow"].forEach(s=>{if(e[s]){const a=typeof e[s]=="object"?e[s].number:e[s];if(a){const d=s.charAt(0).toUpperCase()+s.slice(1);i.push(`${d} ${a} ft.`)}}}),i.length>0?i.join(", "):null}return null}export function getTokenPP(t,r={}){if(!t)return null;const e=getResolvedCreatureMonsterData(t,r);if(e){if(e.passive!==void 0&&e.passive!==null&&e.passive!=="")return Number(e.passive);if(e.skill&&e.skill.perception!==void 0)return 10+(parseInt(e.skill.perception)||0);if(typeof e.senses=="string"){const i=e.senses.match(/passive Perception\s+(\d+)/i);if(i)return parseInt(i[1])}else if(Array.isArray(e.senses))for(const i of e.senses){const a=(typeof i=="string"?i:i?.name||"").match(/passive Perception\s+(\d+)/i);if(a)return parseInt(a[1])}const n=e.wis??e.abilities?.wis?.score??10;return 10+Math.floor((n-10)/2)}const o=r.campaignState||(typeof window<"u"?window.VTT?.campaignState:null);if(t.characterId&&o?.characters){const n=o.characters[t.characterId];if(!n||!n.stats)return null;const i=l=>Math.floor((l-10)/2),s=Math.floor(((n.level||1)-1)/4)+2;let a=10+i(n.stats.wis||10);n.skills&&n.skills.Perception&&(a+=s),n.expertise&&n.expertise.Perception&&(a+=s);const d=n.skillMods&&n.skillMods.Perception?parseInt(n.skillMods.Perception):0;isNaN(d)||(a+=d);const c=n.passiveSkillMods&&n.passiveSkillMods.Perception?parseInt(n.passiveSkillMods.Perception):0;return isNaN(c)||(a+=c),n.skillToggles&&n.skillToggles.filter(l=>l.enabled).forEach(l=>{if(l.target==="passive_all"||l.target==="passive_perception"){const u=parseInt(l.formula)||0;isNaN(u)||(a+=u)}}),a}return null}export function getTokenPassiveStats(t,r={}){if(!t)return{pi:null,pinv:null};const e=getResolvedCreatureMonsterData(t,r);if(e){const n=e.wis??e.abilities?.wis?.score??10,i=e.int??e.abilities?.int?.score??10,s=Math.floor((n-10)/2),a=Math.floor((i-10)/2);let d=10+s;e.skill&&e.skill.insight!==void 0&&(d=10+(parseInt(e.skill.insight)||0));let c=10+a;return e.skill&&e.skill.investigation!==void 0&&(c=10+(parseInt(e.skill.investigation)||0)),{pi:d,pinv:c}}const o=r.campaignState||(typeof window<"u"?window.VTT?.campaignState:null);if(t.characterId&&o?.characters){const n=o.characters[t.characterId];if(!n||!n.stats)return{pi:null,pinv:null};const i=f=>Math.floor((f-10)/2),s=Math.floor(((n.level||1)-1)/4)+2;let a=10+i(n.stats.wis||10);n.skills&&n.skills.Insight&&(a+=s),n.expertise&&n.expertise.Insight&&(a+=s);const d=n.skillMods&&n.skillMods.Insight?parseInt(n.skillMods.Insight):0;isNaN(d)||(a+=d);const c=n.passiveSkillMods&&n.passiveSkillMods.Insight?parseInt(n.passiveSkillMods.Insight):0;isNaN(c)||(a+=c),n.skillToggles&&n.skillToggles.filter(f=>f.enabled).forEach(f=>{if(f.target==="passive_all"||f.target==="passive_insight"){const v=parseInt(f.formula)||0;isNaN(v)||(a+=v)}});let l=10+i(n.stats.int||10);n.skills&&n.skills.Investigation&&(l+=s),n.expertise&&n.expertise.Investigation&&(l+=s);const u=n.skillMods&&n.skillMods.Investigation?parseInt(n.skillMods.Investigation):0;isNaN(u)||(l+=u);const p=n.passiveSkillMods&&n.passiveSkillMods.Investigation?parseInt(n.passiveSkillMods.Investigation):0;return isNaN(p)||(l+=p),n.skillToggles&&n.skillToggles.filter(f=>f.enabled).forEach(f=>{if(f.target==="passive_all"||f.target==="passive_investigation"){const v=parseInt(f.formula)||0;isNaN(v)||(l+=v)}}),{pi:a,pinv:l}}return{pi:null,pinv:null}}export function isTokenTooltipAllowed(t,r={}){if(!t)return!1;const e=r.activeLayer||"token";if((t.layer||"token")!==e)return!1;const n=r.selectedTokenIds||new Set,i=r.selectedTokenId;if(n.has(t.id)||i&&i===t.id)return!1;const s=r.vtt||{},a=r.campaignSettings||{};if(s.role==="GM")return a.gmStatTooltipVisible!=="never";const d=a.playerStatTooltipVisible||"never";return d==="all"?!0:d==="controlled"&&typeof r.isTokenControlledByPlayer=="function"?r.isTokenControlledByPlayer(t):!1}export function showGmTokenTooltip(t,r=!1,e={}){const n=(e.tokens||{})[t];if(!n||!r&&!isTokenTooltipAllowed(n,e))return;hideGmTokenTooltip(e.doc||(typeof document<"u"?document:null),e),e.setPendingTokenTooltipId&&e.setPendingTokenTooltipId(t);const i=getTokenAC(n,e),s=getTokenPP(n,e),a=getTokenSpeed(n,e),{pi:d,pinv:c}=getTokenPassiveStats(n,e),l=Array.isArray(n.conditions)?n.conditions:[],u=l.length>0,p=i!=null&&i!==""?String(i):null,f=a!=null&&a!==""?String(a):null,v=s!=null&&s!==""?String(s):null,y=d!=null&&d!==""?String(d):null,b=c!=null&&c!==""?String(c):null;let h="";u&&(h=`
            <div class="gm-tip-conditions">
                <div class="gm-tip-cond-label">Conditions</div>
                <div class="gm-tip-cond-pills">${l.map(w=>{if(w.isCustom)return`<div class="gm-tip-cond-pill" title="${w.name}" style="border-color: ${w.color}; color: ${w.color};">
                    <i class="fa-solid fa-circle"></i>
                    <span>${w.name}</span>
                </div>`;const T=M[w.name]||"fa-circle-exclamation";return`<div class="gm-tip-cond-pill" title="${w.name}">
                <i class="fa-solid ${T}"></i>
                <span>${w.name}</span>
            </div>`}).join("")}</div>
            </div>`);const x=n.isPlayer?"fa-user":"fa-dragon",g=e.doc||(typeof document<"u"?document:null);if(!g)return;const m=g.createElement("div");m.id="vtt-gm-token-tooltip",m.innerHTML=`
        <div class="gm-tip-header">
            <i class="fa-solid ${x}"></i>
            <span title="${k(n.name||"Unknown")}">${k(n.name||"Unknown")}</span>
        </div>
        <div class="gm-tip-row-primary">
            <div class="gm-tip-stat">
                <div class="gm-tip-stat-label"><i class="fa-solid fa-shield-halved"></i> AC</div>
                <div class="gm-tip-stat-value ${p===null?"na":""}">${p!==null?k(String(p)):"\u2014"}</div>
            </div>
            <div class="gm-tip-stat">
                <div class="gm-tip-stat-label"><i class="fa-solid fa-person-running"></i> Speed</div>
                <div class="gm-tip-stat-value sm ${f===null?"na":""}" title="${k(String(f||""))}">${f!==null?k(String(f)):"\u2014"}</div>
            </div>
        </div>
        <div class="gm-tip-row-passives">
            <div class="gm-tip-stat" title="Passive Perception">
                <div class="gm-tip-stat-label"><i class="fa-solid fa-eye"></i> PP</div>
                <div class="gm-tip-stat-value ${v===null?"na":""}">${v!==null?v:"\u2014"}</div>
            </div>
            <div class="gm-tip-stat" title="Passive Insight">
                <div class="gm-tip-stat-label"><i class="fa-solid fa-brain"></i> PI</div>
                <div class="gm-tip-stat-value ${y===null?"na":""}">${y!==null?y:"\u2014"}</div>
            </div>
            <div class="gm-tip-stat" title="Passive Investigation">
                <div class="gm-tip-stat-label"><i class="fa-solid fa-magnifying-glass"></i> PInv</div>
                <div class="gm-tip-stat-value ${b===null?"na":""}">${b!==null?b:"\u2014"}</div>
            </div>
        </div>
        ${h}
    `,g.body.appendChild(m),_positionGmTooltip(m,n,e)}export function _positionGmTooltip(t,r,e={}){const o=e.viewport;if(!o||!t||!r)return;const n=o.getBoundingClientRect(),i=e.getTokenDrawDimensions||(()=>({drawW:50,drawH:50,tokenRadius:25})),{drawW:s,drawH:a,tokenRadius:d}=i(r),c=e.zoom??1,l=e.panX??0,u=e.panY??0,p=(r.x+s/2)*c+l+n.left,f=(r.y+a/2)*c+u+n.top,v=d*c,y=t.offsetWidth||232,b=t.offsetHeight||160,h=typeof window<"u"?window.innerWidth:1920,x=typeof window<"u"?window.innerHeight:1080;let g=p+v+14;g+y>h-10&&(g=p-v-y-14),g<10&&(g=Math.max(10,Math.min(p-y/2,h-y-10)));let m=f-b/2;const I=x<=900?x-b-74:x-b-10;m=Math.max(10,Math.min(m,I)),t.style.left=`${Math.round(g)}px`,t.style.top=`${Math.round(m)}px`}export function hideGmTokenTooltip(t=typeof document<"u"?document:null,r={}){if(r.clearTooltipTimeout&&r.clearTooltipTimeout(),t){const e=t.getElementById("vtt-gm-token-tooltip");e&&e.remove()}}export function openNoteViewer(t,r={}){const e=r.doc||(typeof document<"u"?document:null);if(!e||!t)return;const o=e.getElementById("vtt-note-viewer");o&&o.remove();let n="";try{const g=typeof window<"u"?window:null;if(t.content&&g?.Renderer){const m=g.Renderer.get(),I=[];m.recursiveRender(t.content,I,{depth:0}),n=I.join("")}else t.content&&(n=`<pre style="white-space:pre-wrap;font-size:12px;">${k(JSON.stringify(t.content,null,2))}</pre>`)}catch(g){n=`<p style="color:#e74c3c;">Error rendering note content: ${k(g?.message||"Unknown error")}</p>`}const i=e.createElement("div");i.id="vtt-note-viewer",i.style.cssText=["position:fixed","inset:0","z-index:9999","display:flex","align-items:center","justify-content:center","background:rgba(10,12,20,0.75)","backdrop-filter:blur(4px)"].join(";");const s=e.createElement("div");s.style.cssText=["position:relative","width:min(700px,92vw)","max-height:80vh","background:linear-gradient(135deg,#12161f,#1a1d2b)","border:1px solid rgba(212,175,55,0.35)","border-radius:12px","box-shadow:0 24px 80px rgba(0,0,0,0.7)","display:flex","flex-direction:column","overflow:hidden"].join(";");const a=e.createElement("div");a.style.cssText=["display:flex","align-items:center","justify-content:space-between","padding:16px 20px","border-bottom:1px solid rgba(212,175,55,0.2)","background:rgba(212,175,55,0.06)","flex-shrink:0"].join(";");const d=e.createElement("h2");d.style.cssText="margin:0;font-size:17px;font-weight:700;color:#d4af37;font-family:var(--font-primary,Inter);",d.textContent=`\u{1F4CD} ${t.name||`Area ${t.areaId||""}`}`;const c=e.createElement("div");c.style.display="flex",c.style.alignItems="center",c.appendChild(d);const l=e.createElement("div");l.style.display="flex",l.style.alignItems="center",l.style.gap="12px";const u=r.vtt||{};if(u.role==="GM"){const g=e.createElement("button");g.innerHTML="\u270F\uFE0F Edit",g.style.cssText=["background:rgba(212,175,55,0.15)","border:1px solid rgba(212,175,55,0.3)","color:#d4af37","padding:4px 10px","border-radius:4px","font-size:12px","cursor:pointer","transition:background 0.2s"].join(";"),g.onmouseover=()=>{g.style.background="rgba(212,175,55,0.25)"},g.onmouseout=()=>{g.style.background="rgba(212,175,55,0.15)"},g.onclick=()=>{i.remove(),openNoteEditor(t,!1,r)},l.appendChild(g)}const p=e.createElement("button");p.textContent="\xD7",p.style.cssText=["background:none","border:none","color:#888","font-size:24px","line-height:1","cursor:pointer","padding:0","display:flex","align-items:center","justify-content:center"].join(";"),p.onclick=()=>i.remove(),l.appendChild(p),a.appendChild(c),a.appendChild(l);const f=e.createElement("div");f.className="vtt-note-content",f.style.cssText=["padding:20px 24px","overflow-y:auto","flex:1","font-family:var(--font-primary,Inter)","font-size:14px","line-height:1.65","color:#d0d4de"].join(";");const v=typeof window<"u"?window.vttSanitizeHtml||window.DOMPurify?.sanitize:null,y=n?typeof v=="function"?v(n):k(n):"";f.innerHTML=y||'<p style="color:#666;font-style:italic;">This note is empty.</p>';const b=e.createElement("div");b.style.cssText=["padding:12px 20px","border-top:1px solid rgba(255,255,255,0.06)","background:rgba(0,0,0,0.2)","display:flex","align-items:center","justify-content:space-between","font-size:12px","color:#666","flex-shrink:0"].join(";");const h=e.createElement("span");u.role==="GM"&&(h.textContent=t.visibleToPlayers?"\u{1F441} Visible to players":"\u{1F512} GM Only",h.style.color=t.visibleToPlayers?"#4caf50":"#888"),b.appendChild(h);const x=e.createElement("button");x.textContent="Close",x.style.cssText=["background:rgba(255,255,255,0.08)","border:1px solid rgba(255,255,255,0.15)","color:#ccc","padding:6px 16px","border-radius:6px","cursor:pointer"].join(";"),x.onclick=()=>i.remove(),b.appendChild(x),s.appendChild(a),s.appendChild(f),s.appendChild(b),i.appendChild(s),e.body.appendChild(i),i.onclick=g=>{g.target===i&&i.remove()}}export function openNoteEditor(t,r=!1,e={}){const o=e.doc||(typeof document<"u"?document:null);if(!o||!t)return;const n=o.getElementById("vtt-note-editor");n&&n.remove();const i=o.createElement("div");i.id="vtt-note-editor",i.style.cssText=["position:fixed","inset:0","z-index:9999","display:flex","align-items:center","justify-content:center","background:rgba(10,12,20,0.75)","backdrop-filter:blur(4px)"].join(";");const s=o.createElement("div");s.style.cssText=["position:relative","width:min(600px,92vw)","max-height:85vh","background:linear-gradient(135deg,#12161f,#1a1d2b)","border:1px solid rgba(212,175,55,0.35)","border-radius:12px","box-shadow:0 24px 80px rgba(0,0,0,0.7)","display:flex","flex-direction:column","overflow:hidden"].join(";");const a=o.createElement("div");a.style.cssText=["display:flex","align-items:center","justify-content:space-between","padding:16px 20px","border-bottom:1px solid rgba(212,175,55,0.2)","background:rgba(212,175,55,0.06)","flex-shrink:0"].join(";");const d=o.createElement("h2");d.style.cssText="margin:0;font-size:16px;font-weight:700;color:#d4af37;font-family:var(--font-primary,Inter);",d.textContent=r?"\u{1F4CD} Add Map Note":`\u{1F4CD} Edit Note: ${t.name||`Area ${t.areaId||""}`}`;const c=o.createElement("button");c.textContent="\xD7",c.style.cssText=["background:none","border:none","color:#888","font-size:24px","line-height:1","cursor:pointer","padding:0"].join(";"),c.onclick=()=>{i.remove(),r&&e.notes&&(e.notes=e.notes.filter(m=>m.id!==t.id),e.renderAll&&e.renderAll())},a.appendChild(d),a.appendChild(c);const l=o.createElement("div");l.style.cssText="padding:20px 24px;overflow-y:auto;flex:1;display:flex;flex-direction:column;gap:14px;";const u=o.createElement("div");u.innerHTML=`
        <label style="display:block;font-size:12px;font-weight:600;color:#aaa;margin-bottom:6px;text-transform:uppercase;letter-spacing:0.5px;">Note Title / Label</label>
        <input id="note-edit-name" type="text" value="${t.name?t.name.replace(/"/g,"&quot;"):""}" placeholder="e.g. 1. Guard Barracks" style="width:100%;box-sizing:border-box;background:#0d1017;border:1px solid #2d3345;color:#fff;padding:8px 12px;border-radius:6px;font-size:14px;">
    `,l.appendChild(u);let p="";typeof t.content=="string"?p=t.content:Array.isArray(t.content)&&(p=t.content.map(m=>typeof m=="string"?m:m&&m.entries?(m.name?`**${m.name}**
`:"")+m.entries.join(`
`):JSON.stringify(m)).join(`

`));const f=o.createElement("div");f.style.display="flex",f.style.flexDirection="column",f.style.flex="1",f.innerHTML=`
        <label style="display:block;font-size:12px;font-weight:600;color:#aaa;margin-bottom:6px;text-transform:uppercase;letter-spacing:0.5px;">Content (Plain text or 5eTools format)</label>
        <textarea id="note-edit-content" rows="9" placeholder="Enter room description, monster details, or trap notes..." style="width:100%;box-sizing:border-box;background:#0d1017;border:1px solid #2d3345;color:#fff;padding:10px 12px;border-radius:6px;font-size:13px;resize:vertical;font-family:var(--font-primary,Inter);line-height:1.5;">${p.replace(/</g,"&lt;")}</textarea>
    `,l.appendChild(f);const v=o.createElement("div");v.style.cssText="display:flex;align-items:center;gap:10px;padding:8px 0;";const y=o.createElement("input");y.type="checkbox",y.id="note-edit-visible",y.checked=!!t.visibleToPlayers,y.style.cursor="pointer";const b=o.createElement("label");b.htmlFor="note-edit-visible",b.textContent="\u{1F441} Visible to players (can click and read this note)",b.style.cssText="font-size:13px;color:#ccc;cursor:pointer;user-select:none;",v.appendChild(y),v.appendChild(b),l.appendChild(v);const h=o.createElement("div");h.style.cssText=["padding:14px 20px","border-top:1px solid rgba(255,255,255,0.06)","background:rgba(0,0,0,0.2)","display:flex","align-items:center","justify-content:flex-end","gap:10px","flex-shrink:0"].join(";");const x=o.createElement("button");x.textContent="Cancel",x.style.cssText=["background:rgba(255,255,255,0.08)","border:1px solid rgba(255,255,255,0.15)","color:#ccc","padding:8px 18px","border-radius:6px","cursor:pointer"].join(";"),x.onclick=()=>{i.remove(),r&&e.notes&&(e.notes=e.notes.filter(m=>m.id!==t.id),e.renderAll&&e.renderAll())};const g=o.createElement("button");g.textContent="Save Note",g.style.cssText=["background:rgba(212,175,55,0.25)","border:1px solid #d4af37","color:#d4af37","padding:8px 20px","border-radius:6px","font-weight:700","cursor:pointer"].join(";"),g.onclick=()=>{const m=o.getElementById("note-edit-name")?.value.trim(),I=o.getElementById("note-edit-content")?.value.trim(),w=o.getElementById("note-edit-visible")?.checked;t.name=m||(t.areaId?`Area ${t.areaId}`:"Note"),t.content=[I],t.visibleToPlayers=w,i.remove();const T=e.vtt||{};T.socket&&e.notes&&T.socket.emit("notes:update",{mapId:e.currentMapId,notes:e.notes}),e.renderAll&&e.renderAll(),r&&openNoteViewer(t,e)},h.appendChild(x),h.appendChild(g),s.appendChild(a),s.appendChild(l),s.appendChild(h),i.appendChild(s),o.body.appendChild(i)}export function closeNoteContextMenu(){if(typeof document>"u")return;const t=document.getElementById("vtt-note-context-menu");t&&t.remove(),typeof window<"u"&&(window.removeEventListener("click",closeNoteContextMenu),window.removeEventListener("contextmenu",closeNoteContextMenu))}export function showNoteContextMenu(t,r,e,o={}){closeNoteContextMenu();const n=o.notes||[],i=n.find(c=>c.id===t);if(!i||typeof document>"u")return;const s=document.createElement("div");s.id="vtt-note-context-menu",s.style.cssText=`position:fixed; left:${r}px; top:${e}px; z-index:9999; background:#1e2330; border:1px solid #3a4155; border-radius:6px; box-shadow:0 8px 16px rgba(0,0,0,0.5); padding:4px 0; min-width:160px; font-family:var(--font-primary,Inter); font-size:13px; color:#ccc;`;const a=(c,l,u)=>{const p=document.createElement("div");p.style.cssText="padding:8px 16px; cursor:pointer; display:flex; align-items:center; gap:10px; transition:background 0.1s;",p.innerHTML=`<span>${l}</span> <span>${c}</span>`,p.onmouseover=()=>{p.style.background="rgba(255,255,255,0.1)",p.style.color="#fff"},p.onmouseout=()=>{p.style.background="transparent",p.style.color="#ccc"},p.onmousedown=f=>{f.stopPropagation(),u(),closeNoteContextMenu()},s.appendChild(p)},d=o.vtt||{};a("Edit","\u270F\uFE0F",()=>openNoteEditor(i,!1,o)),i.visibleToPlayers?a("Make Private","\u270B",()=>{i.visibleToPlayers=!1,d.socket?.emit("notes:update",{mapId:o.currentMapId,notes:n}),o.renderAll?.()}):a("Share with Players","\u{1F441}",()=>{i.visibleToPlayers=!0,d.socket?.emit("notes:update",{mapId:o.currentMapId,notes:n}),o.renderAll?.()}),a("Delete","\u{1F5D1}\uFE0F",()=>{if(o.onDeleteNote)o.onDeleteNote(t);else if(o.notes){const c=o.notes.findIndex(l=>l.id===t);c!==-1&&o.notes.splice(c,1)}d.socket?.emit("notes:update",{mapId:o.currentMapId,notes:o.notes}),o.renderAll?.()}),document.body.appendChild(s),typeof window<"u"&&setTimeout(()=>{window.addEventListener("click",closeNoteContextMenu),window.addEventListener("contextmenu",closeNoteContextMenu)},10)}export function showAddNoteContextMenu(t,r,e,o,n={}){if(closeNoteContextMenu(),typeof document>"u")return;const i=document.createElement("div");i.id="vtt-note-context-menu",i.style.cssText=`position:fixed; left:${e}px; top:${o}px; z-index:9999; background:#1e2330; border:1px solid #3a4155; border-radius:6px; box-shadow:0 8px 16px rgba(0,0,0,0.5); padding:4px 0; min-width:160px; font-family:var(--font-primary,Inter); font-size:13px; color:#ccc;`;const s=document.createElement("div");s.style.cssText="padding:8px 16px; cursor:pointer; display:flex; align-items:center; gap:10px; transition:background 0.1s;",s.innerHTML="<span>\u2795</span> <span>Add Note Here</span>",s.onmouseover=()=>{s.style.background="rgba(255,255,255,0.1)",s.style.color="#fff"},s.onmouseout=()=>{s.style.background="transparent",s.style.color="#ccc"},s.onmousedown=a=>{a.stopPropagation(),closeNoteContextMenu();const d={id:"note_"+Date.now()+Math.random().toString(36).substring(2,7),name:"",content:"",x:t,y:r,visibleToPlayers:!1};n.notes&&n.notes.push(d),openNoteEditor(d,!0,n)},i.appendChild(s),document.body.appendChild(i),typeof window<"u"&&setTimeout(()=>{window.addEventListener("click",closeNoteContextMenu),window.addEventListener("contextmenu",closeNoteContextMenu)},10)}export function renderNotePins(t,r={}){if(!t)return;const e=r.vtt||{},o=r.isGmViewing??e.role==="GM",n=r.activeLayer||"token",i=r.notes||[];if(!(o&&n==="notes"||e.role!=="GM"))return;const s=r.isRectInViewport||(()=>!0),a=r.isPointVisible||(()=>!0),d=r.hoveredNoteId,c=r.selectedNoteId,l=(t.getTransform?t.getTransform()?.a:1)||1;i.forEach(u=>{const p=e.role!=="GM";if(p&&!u.visibleToPlayers||!a(u.x,u.y)||!s(u.x-25,u.y-25,50,50,200))return;const f=d===u.id,v=c===u.id,y=f?p?15:17:p?12:14;t.save(),t.translate(u.x,u.y),t.scale(1/l,1/l),v&&!p&&(t.beginPath(),t.arc(0,0,y+6,0,Math.PI*2),t.strokeStyle="rgba(212, 175, 55, 0.9)",t.lineWidth=2.5,t.stroke()),t.beginPath(),t.arc(0,0,y,0,Math.PI*2),p?t.fillStyle=f?"#5c90ff":"rgba(60, 120, 255, 0.85)":t.fillStyle=f?"#d4af37":"rgba(212, 175, 55, 0.85)",t.strokeStyle="#1a1d27",t.lineWidth=2,t.fill(),t.stroke(),t.font=`${y}px serif`,t.textAlign="center",t.textBaseline="middle",t.fillStyle="#ffffff",t.fillText("\u{1F4CD}",0,0),!p&&u.visibleToPlayers&&(t.font="10px serif",t.fillText("\u{1F441}",y-2,-y+2)),t.font='bold 11px "Open Sans", Arial, sans-serif',t.fillStyle="#ffffff",t.shadowColor="rgba(0,0,0,0.9)",t.shadowBlur=4,t.textAlign="center",t.textBaseline="top",t.fillText(u.name||(u.areaId?`Area ${u.areaId}`:"Note"),0,y+4),t.restore()})}
