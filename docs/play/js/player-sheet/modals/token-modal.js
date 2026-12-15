import{openTokenCropper as T}from"../../canvas/tokens/vtt-token-cropper.js?v=mxonw4yz";import{isAnimatedMedia as S,promptAnimatedMediaChoice as L}from"../../canvas/tokens/vtt-canvas-token-borders.js?v=mxonw4yz";import{escapeHtml as C}from"../../vtt-utils.js?v=mxonw4yz";let x=[];export function getTempPlayerAurasList(){return x}export function setTempPlayerAurasList(t){x=t}export function getPlayerActiveTokenUrl(t){if(!t)return"favicon.svg";if(Array.isArray(t.tokenImages)&&t.tokenImages.length>0){const i=typeof t.activeTokenIndex=="number"&&t.activeTokenIndex>=0&&t.activeTokenIndex<t.tokenImages.length?t.activeTokenIndex:0,c=t.tokenImages[i]||t.tokenImages[0],s=typeof c=="string"?c:c?.url||"";if(s)return s}const a=t.isCompanion?"companion":"player";return t.tokenImage||t.avatar||t.img||t.avatarUrl||(t.monsterData&&typeof window.Renderer<"u"&&window.Renderer.monster?window.Renderer.monster.getTokenUrl(t.monsterData):null)||(typeof window<"u"&&window.VTT?.generateArcaneToken?window.VTT.generateArcaneToken(t.name||"Hero",a):null)||"favicon.svg"}export function updateTokenPortrait(t){const a=document.getElementById("pc-token-portrait");if(!a)return;a.innerHTML="";const i=(t||"").split("?")[0].toLowerCase(),c=typeof window.getSafeVttUrl=="function"?window.getSafeVttUrl(t):t&&(t.includes("discordapp.com")||t.includes("discordapp.net"))?"/api/proxy-discord?url="+encodeURIComponent(t):t,s=i.match(/\.(mp4|webm|ogg)$/i),p=t&&(t.includes("youtube.com/embed")||t.includes("youtube.com/watch")||t.includes("youtu.be/"));let e;s?(e=document.createElement("video"),e.src=c,e.muted=!0,e.loop=!0,e.autoplay=!0,e.playsInline=!0,e.draggable=!1,e.style.cssText="width:100%; height:100%; object-fit:cover; display:block; pointer-events:none;",a.appendChild(e),e.play().catch(()=>{})):p?(e=document.createElement("iframe"),e.src=c,e.frameBorder="0",e.allow="autoplay; encrypted-media",e.style.cssText="width:100%; height:100%; pointer-events:none; border:none;",a.appendChild(e)):(e=document.createElement("img"),e.src=c||"favicon.svg",e.draggable=!1,e.style.cssText="width:100%; height:100%; object-fit:cover; display:block;",a.appendChild(e))}export function renderPlayerAuraList(){const t=document.getElementById("pc-token-auras-list");if(t){if(t.innerHTML="",x.length===0){t.innerHTML=`
            <div style="font-size: 0.8rem; color: var(--color-text-muted); text-align: center; padding: 20px; font-style: italic; background: rgba(0,0,0,0.1); border-radius: 6px; border: 1px dashed rgba(255,255,255,0.06);">
                No active auras configured for this token.
            </div>
        `;return}x.forEach((a,i)=>{a.enabled===void 0&&(a.enabled=!0);const c=a.enabled!==!1,s=a.name||"",p=a.range!==void 0?a.range:10,e=a.shape||"circle",n=a.style||"both",d=a.opacity!==void 0?a.opacity:.3,o=a.color||"#d4af37",y=!!a.isExpanded,l=document.createElement("div");l.className="aura-item-card glass-flat",l.style.border="1px solid rgba(255,255,255,0.06)",l.style.borderRadius="6px",l.style.padding="10px",l.style.background=c?"rgba(0,0,0,0.15)":"rgba(0,0,0,0.08)",l.style.opacity=c?"1":"0.7",l.innerHTML=`
            <div class="aura-item-header" style="display: flex; align-items: center; justify-content: space-between; cursor: pointer; user-select: none;">
                <div style="display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0;">
                    <i class="fa-solid fa-chevron-right aura-chevron" style="transition: transform 0.2s; font-size: 0.75rem; color: var(--color-text-muted); ${y?"transform: rotate(90deg);":""}"></i>
                    <label class="aura-toggle-wrapper" style="margin: 0; display: flex; align-items: center; cursor: pointer;" title="${c?"Disable Aura":"Enable Aura"}">
                        <input type="checkbox" class="aura-enable-toggle" ${c?"checked":""} style="cursor: pointer; width: 14px; height: 14px; accent-color: var(--color-gold-base);">
                    </label>
                    <span class="aura-title-text" style="font-size: 0.8rem; font-weight: bold; color: ${c?"var(--color-text-primary)":"var(--color-text-muted)"}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                        ${s?`<strong>${C(s)}</strong>`:`Aura ${i+1}`}: <span style="font-weight: normal; opacity: 0.85;">${p}ft ${e.charAt(0).toUpperCase()+e.slice(1)}</span>
                    </span>
                </div>
                <div style="display: flex; align-items: center; gap: 8px; margin-left: 8px;">
                    <span class="swatch-preview" style="width: 14px; height: 14px; border-radius: 50%; background: ${o}; border: 1px solid rgba(255,255,255,0.2); opacity: ${c?"1":"0.4"};"></span>
                    <button type="button" class="btn-delete-aura btn btn-icon btn-danger btn-xxs" style="padding: 2px 4px; font-size: 0.7rem; border-radius: 4px;" title="Delete Aura">
                        <i class="fa-solid fa-trash pointer-events-none"></i>
                    </button>
                </div>
            </div>
            
            <div class="aura-item-details ${y?"":"vtt-hidden"}" style="margin-top: 10px; border-top: 1px solid rgba(255,255,255,0.04); padding-top: 10px;">
                <div class="form-group" style="margin-bottom: 8px;">
                    <label style="font-size: 0.72rem; color: var(--color-text-secondary); margin-bottom: 2px;">Aura Label / Name</label>
                    <input type="text" class="aura-name-input" placeholder="e.g. Spirit Guardians, Aura of Courage" value="${C(s)}" style="width: 100%; font-size: 0.8rem; padding: 4px 8px;">
                </div>
                <div class="flex-row">
                    <div class="form-group w-50" style="margin-bottom: 0;">
                        <label style="font-size: 0.72rem; color: var(--color-text-secondary); margin-bottom: 2px;">Aura Range (ft)</label>
                        <input type="number" class="aura-range-input" min="5" max="150" step="5" value="${p}" style="width: 100%; font-size: 0.8rem; padding: 4px 8px;">
                    </div>
                    <div class="form-group w-50" style="margin-bottom: 0;">
                        <label style="font-size: 0.72rem; color: var(--color-text-secondary); margin-bottom: 2px;">Aura Shape</label>
                        <select class="aura-shape-select" style="width: 100%; font-size: 0.8rem; padding: 4px 8px;">
                            <option value="circle" ${e==="circle"?"selected":""}>Circle</option>
                            <option value="square" ${e==="square"?"selected":""}>Square</option>
                        </select>
                    </div>
                </div>
                
                <div class="flex-row mt-2">
                    <div class="form-group w-50" style="margin-bottom: 0;">
                        <label style="font-size: 0.72rem; color: var(--color-text-secondary); margin-bottom: 2px;">Aura Render Style</label>
                        <select class="aura-style-select" style="width: 100%; font-size: 0.8rem; padding: 4px 8px;">
                            <option value="both" ${n==="both"?"selected":""}>Fill & Border</option>
                            <option value="fill" ${n==="fill"?"selected":""}>Fill Only</option>
                            <option value="border" ${n==="border"?"selected":""}>Border Only</option>
                        </select>
                    </div>
                    <div class="form-group w-50" style="margin-bottom: 0;">
                        <label style="font-size: 0.72rem; color: var(--color-text-secondary); margin-bottom: 2px;">Aura Opacity</label>
                        <div style="display: flex; align-items: center; gap: 8px; height: 28px;">
                            <input type="range" class="aura-opacity-slider" min="0.05" max="1.0" step="0.05" value="${d}" style="flex: 1; cursor: pointer;">
                            <span class="aura-opacity-val" style="font-family: monospace; font-size: 0.8rem; font-weight: bold; width: 36px; text-align: right;">${Math.round(d*100)}%</span>
                        </div>
                    </div>
                </div>
                
                <div class="form-group mt-2" style="margin-bottom: 0;">
                    <label style="font-size: 0.72rem; color: var(--color-text-secondary); margin-bottom: 2px;">Aura Color</label>
                    <div class="aura-color-picker-row" style="display: flex; align-items: center; gap: 12px; margin-top: 6px;">
                        <input type="color" class="aura-color-input" value="${o}" style="width: 44px; height: 32px; border: 1px solid var(--color-border-subtle); border-radius: 4px; padding: 0; cursor: pointer; background: none;">
                    </div>
                </div>
            </div>
        `,t.appendChild(l);const f=l.querySelector(".aura-item-header"),r=l.querySelector(".aura-item-details"),u=l.querySelector(".aura-chevron");f.addEventListener("click",m=>{if(m.target.closest(".btn-delete-aura")||m.target.closest(".aura-toggle-wrapper"))return;r.classList.contains("vtt-hidden")?(r.classList.remove("vtt-hidden"),u.style.transform="rotate(90deg)",x[i].isExpanded=!0):(r.classList.add("vtt-hidden"),u.style.transform="rotate(0deg)",x[i].isExpanded=!1)});const g=l.querySelector(".aura-enable-toggle"),b=l.querySelector(".aura-name-input"),v=l.querySelector(".swatch-preview"),w=l.querySelector(".aura-title-text"),k=()=>{const m=l.querySelector(".aura-range-input").value,h=l.querySelector(".aura-shape-select").value,E=x[i].name,O=x[i].enabled!==!1;w.innerHTML=`
                ${E?`<strong>${C(E)}</strong>`:`Aura ${i+1}`}: <span style="font-weight: normal; opacity: 0.85;">${m}ft ${h.charAt(0).toUpperCase()+h.slice(1)}</span>
            `,w.style.color=O?"var(--color-text-primary)":"var(--color-text-muted)"};g.addEventListener("change",m=>{m.stopPropagation();const h=g.checked;x[i].enabled=h,k(),v.style.opacity=h?"1":"0.4",l.style.opacity=h?"1":"0.7",l.style.background=h?"rgba(0,0,0,0.15)":"rgba(0,0,0,0.08)"}),b.addEventListener("input",()=>{x[i].name=b.value.trim(),k()}),l.querySelector(".aura-range-input").addEventListener("input",m=>{x[i].range=parseInt(m.target.value)||10,k()}),l.querySelector(".aura-shape-select").addEventListener("change",m=>{x[i].shape=m.target.value,k()}),l.querySelector(".aura-style-select").addEventListener("change",m=>{x[i].style=m.target.value}),l.querySelector(".aura-opacity-slider").addEventListener("input",m=>{const h=parseFloat(m.target.value)||.3;x[i].opacity=h,l.querySelector(".aura-opacity-val").textContent=`${Math.round(h*100)}%`}),l.querySelector(".aura-color-input").addEventListener("input",m=>{x[i].color=m.target.value,v.style.background=m.target.value}),l.querySelector(".btn-delete-aura").addEventListener("click",m=>{m.stopPropagation(),x.splice(i,1),renderPlayerAuraList()})})}}export function renderPlayerTokenGallery(t={}){const{getCurrentChar:a=()=>window.currentChar}=t,i=a(),c=document.getElementById("pc-token-gallery");if(c){if(c.innerHTML="",!i||!i.tokenImages||i.tokenImages.length===0){c.innerHTML='<span style="color:var(--color-text-muted); font-size:0.8rem; font-style:italic;">No token artwork added.</span>';return}i.tokenImages.forEach((s,p)=>{const e=i.activeTokenIndex===p,n=s.url||"",d=typeof window.getSafeVttUrl=="function"?window.getSafeVttUrl(n):n&&(n.includes("discordapp.com")||n.includes("discordapp.net"))?"/api/proxy-discord?url="+encodeURIComponent(n):n,y=n.split("?")[0].toLowerCase().match(/\.(mp4|webm|ogg)$/i),l=n.includes("youtube.com/embed")||n.includes("youtube.com/watch")||n.includes("youtu.be/"),f=document.createElement("div");f.style.cssText=`position:relative; width:64px; height:64px; border-radius:4px; overflow:hidden; border:2px solid ${e?"var(--color-success-base)":"transparent"}; cursor:pointer;`,f.className="pc-token-gal-item",f.dataset.idx=p;let r;if(y?(r=document.createElement("video"),r.src=d,r.muted=!0,r.loop=!0,r.autoplay=!0,r.playsInline=!0,r.style.cssText="width:100%; height:100%; object-fit:cover; display:block;",r.play().catch(()=>{})):l?(r=document.createElement("iframe"),r.src=d,r.frameBorder="0",r.allow="autoplay; encrypted-media",r.style.cssText="width:100%; height:100%; pointer-events:none; border:none;"):(r=document.createElement("img"),r.src=d,r.title=s.name||"Token",r.style.cssText="width:100%; height:100%; object-fit:cover; display:block;"),f.appendChild(r),e){const b=document.createElement("div");b.style.cssText="position:absolute; top:2px; right:2px; background:var(--color-success-base); color:var(--color-on-success, #fff); border-radius:50%; width:16px; height:16px; font-size:0.6rem; display:flex; align-items:center; justify-content:center;",b.innerHTML='<i class="fa-solid fa-check"></i>',f.appendChild(b)}const u=document.createElement("button");u.className="btn btn-secondary btn-xxs pc-token-gal-crop",u.dataset.idx=p,u.style.cssText="position:absolute; bottom:2px; left:2px; padding:2px 4px;",u.title="Crop / Frame Token Art",u.innerHTML='<i class="fa-solid fa-crop"></i>',f.appendChild(u),u.addEventListener("click",b=>{b.stopPropagation(),!(S(s.url,s.name)&&!confirm("Cropping an animated token will freeze its animation into a static frame. Do you want to continue?"))&&T({sourceUrl:s.originalUrl||s.url,initialFraming:s.framing||{},initialBorder:I(i.tokenBorder),tokenName:i.name||"Hero",onSave:v=>{s.url=v.url,s.originalUrl=v.originalUrl,s.framing=v.framing,v.border&&(i.tokenBorder=v.border,B(v.border)),i.activeTokenIndex=p,updateTokenPortrait(v.url),renderPlayerTokenGallery(t)}})});const g=document.createElement("button");g.className="btn btn-danger btn-xxs pc-token-gal-del",g.dataset.idx=p,g.style.cssText="position:absolute; bottom:2px; right:2px; padding:2px 4px;",g.innerHTML='<i class="fa-solid fa-trash"></i>',f.appendChild(g),f.addEventListener("click",b=>{b.target.closest(".pc-token-gal-del")||(i.activeTokenIndex=p,updateTokenPortrait(s.url),renderPlayerTokenGallery(t))}),g.addEventListener("click",b=>{b.stopPropagation(),i.tokenImages.splice(p,1),i.activeTokenIndex>=i.tokenImages.length?i.activeTokenIndex=Math.max(0,i.tokenImages.length-1):i.activeTokenIndex>p&&i.activeTokenIndex--,renderPlayerTokenGallery(t)}),c.appendChild(f),y&&r.play().catch(()=>{})})}}export function setupPlayerTokenEditListeners(t={}){const{getCurrentChar:a=()=>window.currentChar,saveAndEmit:i=e=>window.saveAndEmit?.(e),renderSheetData:c=e=>window.renderSheetData?.(e)}=t;document.getElementById("modal-pc-token-edit-close")?.addEventListener("click",()=>{document.getElementById("modal-pc-token-edit")?.classList.add("vtt-hidden"),document.getElementById("modal-pc-token-edit-overlay")?.classList.add("vtt-hidden")}),document.getElementById("modal-pc-token-edit-overlay")?.addEventListener("click",()=>{document.getElementById("modal-pc-token-edit")?.classList.add("vtt-hidden"),document.getElementById("modal-pc-token-edit-overlay")?.classList.add("vtt-hidden")}),document.getElementById("btn-pc-token-add-url")?.addEventListener("click",async()=>{const e=a(),n=document.getElementById("pc-token-add-url");let d=n?.value.trim();if(d){const o=document.getElementById("btn-pc-token-add-url"),y=o.innerHTML;o.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i>';try{const l=await fetch("/api/player-token/url",{method:"POST",headers:typeof window<"u"&&typeof window.vttAuthHeaders=="function"?window.vttAuthHeaders({"Content-Type":"application/json"}):{"Content-Type":"application/json"},body:JSON.stringify({url:d})});if(l.ok){const f=await l.json();n&&(n.value="");const r=()=>{e.tokenImages||(e.tokenImages=[]),e.tokenImages.push({url:f.url,originalUrl:d,name:"URL Media"}),e.activeTokenIndex=e.tokenImages.length-1,updateTokenPortrait(f.url),renderPlayerTokenGallery(t)},u=()=>{T({sourceUrl:f.url,tokenName:e.name||"Hero",initialBorder:I(e.tokenBorder),onSave:g=>{e.tokenImages||(e.tokenImages=[]),e.tokenImages.push({url:g.url,originalUrl:g.originalUrl,framing:g.framing,name:"URL Media"}),g.border&&(e.tokenBorder=g.border,B(g.border)),e.activeTokenIndex=e.tokenImages.length-1,updateTokenPortrait(g.url),renderPlayerTokenGallery(t)}})};S(f.url,d)?L({url:f.url,fileName:d,onDirect:r,onCrop:u}):u()}else alert("Failed to process URL.")}catch(l){alert("Error: "+l.message)}finally{o.innerHTML=y}}}),document.getElementById("btn-pc-token-upload")?.addEventListener("click",async()=>{const e=a(),n=document.getElementById("pc-token-file");if(!n||n.files.length===0)return alert("Select a file first.");const d=n.files[0],o=new FormData;o.append("file",d);const y=document.getElementById("btn-pc-token-upload"),l=y.innerHTML;y.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i>';const f=typeof window<"u"&&typeof window.vttAuthHeaders=="function"?window.vttAuthHeaders():window.VTT?.gmSessionToken?{"x-gm-token":window.VTT.gmSessionToken}:{};try{const r=await fetch("/api/assets/upload",{method:"POST",headers:f,body:o});if(r.ok){const u=await r.json();n.value="";const g=()=>{e.tokenImages||(e.tokenImages=[]),e.tokenImages.push({url:u.url,originalUrl:u.url,name:d.name}),e.activeTokenIndex=e.tokenImages.length-1,updateTokenPortrait(u.url),renderPlayerTokenGallery(t)},b=()=>{T({sourceUrl:u.url,tokenName:e.name||"Hero",initialBorder:I(e.tokenBorder),onSave:v=>{e.tokenImages||(e.tokenImages=[]),e.tokenImages.push({url:v.url,originalUrl:v.originalUrl,framing:v.framing,name:d.name}),v.border&&(e.tokenBorder=v.border,B(v.border)),e.activeTokenIndex=e.tokenImages.length-1,updateTokenPortrait(v.url),renderPlayerTokenGallery(t)}})};S(u.url,d.name)?L({url:u.url,fileName:d.name,onDirect:g,onCrop:b}):b()}else{const u=await r.json().catch(()=>null);alert("Upload failed: "+(u?.error||r.statusText||"Server error"))}}catch(r){alert("Error: "+r.message)}finally{y.innerHTML=l}}),document.getElementById("btn-pc-token-add-aura")?.addEventListener("click",()=>{x.forEach(n=>n.isExpanded=!1),x.push({name:"",enabled:!0,range:10,shape:"circle",style:"both",opacity:.3,color:"#d4af37",isExpanded:!0}),renderPlayerAuraList();const e=document.getElementById("pc-token-auras-list");setTimeout(()=>{e&&(e.scrollTop=e.scrollHeight)},50)});const s=(e,n)=>{["tab-btn-pc-fx-overlay","tab-btn-pc-fx-vignette","tab-btn-pc-fx-shadow"].forEach(d=>document.getElementById(d)?.classList.remove("active")),["panel-pc-fx-overlay","panel-pc-fx-vignette","panel-pc-fx-shadow"].forEach(d=>document.getElementById(d)?.classList.add("vtt-hidden")),document.getElementById(e)?.classList.add("active"),document.getElementById(n)?.classList.remove("vtt-hidden")};document.getElementById("tab-btn-pc-fx-overlay")?.addEventListener("click",()=>s("tab-btn-pc-fx-overlay","panel-pc-fx-overlay")),document.getElementById("tab-btn-pc-fx-vignette")?.addEventListener("click",()=>s("tab-btn-pc-fx-vignette","panel-pc-fx-vignette")),document.getElementById("tab-btn-pc-fx-shadow")?.addEventListener("click",()=>s("tab-btn-pc-fx-shadow","panel-pc-fx-shadow"));const p=(e,n)=>{document.getElementById(e)?.addEventListener("change",d=>{d.target.checked?document.getElementById(n)?.classList.remove("vtt-hidden"):document.getElementById(n)?.classList.add("vtt-hidden")})};p("pc-token-edit-fx-overlay-enabled","pc-fx-overlay-details"),p("pc-token-edit-fx-vignette-enabled","pc-fx-vignette-details"),p("pc-token-edit-fx-shadow-enabled","pc-fx-shadow-details"),document.getElementById("pc-token-edit-fx-overlay-opacity")?.addEventListener("input",e=>{const n=document.getElementById("val-pc-fx-overlay-opacity");n&&(n.textContent=`${Math.round(e.target.value*100)}%`)}),document.getElementById("pc-token-edit-fx-vignette-opacity")?.addEventListener("input",e=>{const n=document.getElementById("val-pc-fx-vignette-opacity");n&&(n.textContent=`${Math.round(e.target.value*100)}%`)}),document.getElementById("pc-token-edit-fx-shadow-opacity")?.addEventListener("input",e=>{const n=document.getElementById("val-pc-fx-shadow-opacity");n&&(n.textContent=`${Math.round(e.target.value*100)}%`)}),document.getElementById("pc-token-edit-border-width")?.addEventListener("input",e=>{const n=document.getElementById("val-pc-token-edit-border-width");n&&(n.textContent=`${e.target.value}px`)}),document.getElementById("pc-token-edit-border-style")?.addEventListener("change",e=>{const n=document.getElementById("pc-token-edit-frame-group");n&&n.classList.toggle("vtt-hidden",e.target.value!=="frame")}),document.getElementById("modal-pc-token-edit-save")?.addEventListener("click",()=>{const e=a();if(e){if(e.tokenSize=parseFloat(document.getElementById("pc-token-edit-size")?.value)||1,e.tokenSight=parseInt(document.getElementById("pc-token-edit-sight")?.value)||60,e.tokenBorder=I(e.tokenBorder),e.tokenAuras=x.map(n=>{const{isExpanded:d,...o}=n;return o}),e.fxOverlayEnabled=!!document.getElementById("pc-token-edit-fx-overlay-enabled")?.checked,e.fxOverlayOpacity=parseFloat(document.getElementById("pc-token-edit-fx-overlay-opacity")?.value)||.3,e.fxOverlayColor=document.getElementById("pc-token-edit-fx-overlay-color")?.value||"#007bff",e.fxVignetteEnabled=!!document.getElementById("pc-token-edit-fx-vignette-enabled")?.checked,e.fxVignetteOpacity=parseFloat(document.getElementById("pc-token-edit-fx-vignette-opacity")?.value)||.6,e.fxVignetteColor=document.getElementById("pc-token-edit-fx-vignette-color")?.value||"#000000",e.fxShadowEnabled=!!document.getElementById("pc-token-edit-fx-shadow-enabled")?.checked,e.fxShadowBlur=parseInt(document.getElementById("pc-token-edit-fx-shadow-blur")?.value)||12,e.fxShadowOffset=parseInt(document.getElementById("pc-token-edit-fx-shadow-offset")?.value)||4,e.fxShadowColor=document.getElementById("pc-token-edit-fx-shadow-color")?.value||"#000000",e.fxShadowOpacity=parseFloat(document.getElementById("pc-token-edit-fx-shadow-opacity")?.value)||.7,i(e),c(e),window.VTT&&window.VTT.canvasEngine){const n=window.VTT.canvasEngine.getTokens();let d=!1;if(Object.values(n).forEach(o=>{if(o.characterId===e.id||o.isPlayer&&o.name===e.name){const y=getPlayerActiveTokenUrl(e);o.img=y,o.size=e.tokenSize,o.sightRange=e.tokenSight;const l=y.split("?")[0].toLowerCase();o.isGif=l.endsWith(".gif")||y.includes(".gif"),o.isVideo=!o.isGif&&(l.endsWith(".mp4")||l.endsWith(".webm")||l.endsWith(".ogg")||l.endsWith(".m4v")||l.endsWith(".mov")||y.includes("youtube.com")||y.includes("youtu.be")||y.includes("pinimg.com/videos")),o.auras=JSON.parse(JSON.stringify(e.tokenAuras||[])),o.auras.length>0?(o.auraEnabled=!0,o.auraRange=o.auras[0].range,o.auraShape=o.auras[0].shape,o.auraStyle=o.auras[0].style,o.auraOpacity=o.auras[0].opacity,o.auraColor=o.auras[0].color):o.auraEnabled=!1,o.fxOverlayEnabled=e.fxOverlayEnabled,o.fxOverlayOpacity=e.fxOverlayOpacity,o.fxOverlayColor=e.fxOverlayColor,o.fxVignetteEnabled=e.fxVignetteEnabled,o.fxVignetteOpacity=e.fxVignetteOpacity,o.fxVignetteColor=e.fxVignetteColor,o.fxShadowEnabled=e.fxShadowEnabled,o.fxShadowBlur=e.fxShadowBlur,o.fxShadowOffset=e.fxShadowOffset,o.fxShadowColor=e.fxShadowColor,o.fxShadowOpacity=e.fxShadowOpacity,o.border=JSON.parse(JSON.stringify(e.tokenBorder||{})),o.ringColor=e.tokenBorder?.color||"#007bff",o.isBorderless=e.tokenBorder?.style==="none",o.name=e.name,o.hp=e.hpCurrent,o.maxHp=e.hpMax,o.tempHp=e.tempHp||0,o.characterId=e.id,d=!0}}),d&&(window.VTT.canvasEngine.setTokens(n),window.VTT?.chatEngine?.updateCombatantTokenArt)){const o=getPlayerActiveTokenUrl(e);window.VTT.chatEngine.updateCombatantTokenArt(null,o,e.id)}}document.getElementById("modal-pc-token-edit")?.classList.add("vtt-hidden"),document.getElementById("modal-pc-token-edit-overlay")?.classList.add("vtt-hidden")}})}export function ensurePlayerTokenEditModalExists(t={}){if(document.getElementById("modal-pc-token-edit"))return;const a=document.createElement("div");a.innerHTML=`
        <div id="modal-pc-token-edit-overlay" class="vtt-sheet-submodal-overlay vtt-hidden"></div>
        <div id="modal-pc-token-edit" class="vtt-sheet-submodal vtt-hidden" style="width:500px;">
            <div style="padding:16px; border-bottom:1px solid var(--color-border-subtle); display:flex; justify-content:space-between; align-items:center;">
                <h3 style="margin:0; color:var(--color-gold-base);">Player Token Settings</h3>
                <button id="modal-pc-token-edit-close" style="background:transparent; border:none; color:var(--color-text-muted); cursor:pointer; font-size:1.2rem;"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div style="padding:16px; overflow-y:auto; flex:1; display:flex; flex-direction:column; gap:16px;">
                <!-- Token Art Section -->
                <div class="form-group">
                    <h4 style="margin:0 0 12px 0; color:var(--color-text-primary);">Token Artwork</h4>
                    <div style="display:flex; gap:8px; margin-bottom:8px;">
                        <input type="text" id="pc-token-add-url" placeholder="Image URL..." style="flex:1;">
                        <button id="btn-pc-token-add-url" class="btn btn-secondary btn-xs">Add URL</button>
                    </div>
                    <div style="display:flex; align-items:center; gap:8px; margin-bottom:12px;">
                        <span style="font-size:0.75rem; color:var(--color-text-muted);">OR</span>
                        <input type="file" id="pc-token-file" accept="image/*,video/mp4,video/webm" style="font-size:0.75rem; color:var(--color-text-muted);">
                        <button id="btn-pc-token-upload" class="btn btn-secondary btn-xs">Upload</button>
                    </div>
                    <div id="pc-token-gallery" style="display:flex; flex-wrap:wrap; gap:8px; padding:8px; background:rgba(0,0,0,0.2); border-radius:4px; min-height:80px;">
                        <!-- Gallery items injected here -->
                    </div>
                </div>
                
                <div class="flex-row">
                    <div class="form-group w-50">
                        <label>Token Size Category</label>
                        <select id="pc-token-edit-size" style="width:100%;">
                            <option value="0.5">Small (0.5x0.5 Grid)</option>
                            <option value="1">Medium (1x1 Grid)</option>
                            <option value="2">Large (2x2)</option>
                            <option value="3">Huge (3x3)</option>
                            <option value="4">Gargantuan (4x4)</option>
                        </select>
                    </div>
                    <div class="form-group w-50">
                        <label>Sight Range (ft)</label>
                        <input type="number" id="pc-token-edit-sight" min="0" max="240" step="5" value="60" style="width:100%;" disabled title="Token Sight is managed automatically from the Build Tab Vision settings.">
                        <small style="color:var(--color-text-muted); font-size:0.7rem; margin-top:2px; display:block;">Managed by Build Tab</small>
                    </div>
                </div>

                <!-- Token Border & Frame Section -->
                <div class="form-group border-top-subtle pt-3 mt-3">
                    <h4 style="margin: 0 0 12px 0; font-size: 0.9rem; color: var(--color-gold-base); font-family: var(--font-heading); display: flex; align-items: center; justify-content: space-between;">
                        <span><i class="fa-solid fa-shapes"></i> Token Border & Frame</span>
                    </h4>
                    <div class="flex-row">
                        <div class="form-group w-50" style="margin-bottom: 8px;">
                            <label style="font-size: 0.72rem; color: var(--color-text-secondary); margin-bottom: 2px;">Border Shape</label>
                            <select id="pc-token-edit-border-shape" style="width: 100%; font-size: 0.8rem; padding: 4px 6px;">
                                <option value="circle">Circle (Round)</option>
                                <option value="squircle">Squircle (Rounded Square)</option>
                                <option value="square">Square</option>
                                <option value="hexagon">Hexagon</option>
                                <option value="octagon">Octagon</option>
                                <option value="shield">Shield</option>
                            </select>
                        </div>
                        <div class="form-group w-50" style="margin-bottom: 8px;">
                            <label style="font-size: 0.72rem; color: var(--color-text-secondary); margin-bottom: 2px;">Border Style</label>
                            <select id="pc-token-edit-border-style" style="width: 100%; font-size: 0.8rem; padding: 4px 6px;">
                                <option value="solid">Solid Line</option>
                                <option value="double">Double Ring</option>
                                <option value="dashed">Dashed Line</option>
                                <option value="glow">Neon Glow</option>
                                <option value="frame">Thematic Frame</option>
                                <option value="none">Borderless</option>
                            </select>
                        </div>
                    </div>
                    <div id="pc-token-edit-frame-group" class="form-group vtt-hidden" style="margin-bottom: 8px;">
                        <label style="font-size: 0.72rem; color: var(--color-gold-base); margin-bottom: 2px;">Thematic Frame Preset</label>
                        <select id="pc-token-edit-frame-preset" style="width: 100%; font-size: 0.8rem; padding: 4px 6px;">
                            <option value="ornate_gold">\u2728 Ornate Gold Filigree</option>
                            <option value="silver_mithral">\u{1F6E1}\uFE0F Mithral Silver Ring</option>
                            <option value="gothic_iron">\u26D3\uFE0F Gothic Spiked Iron</option>
                            <option value="arcane_runic">\u{1F52E} Glowing Arcane Runes</option>
                            <option value="legendary_crown">\u{1F451} Legendary Boss Crown</option>
                        </select>
                    </div>
                    <div class="flex-row">
                        <div class="form-group w-50" style="margin-bottom: 0;">
                            <label style="font-size: 0.72rem; color: var(--color-text-secondary); margin-bottom: 2px;">Border Color</label>
                            <input type="color" id="pc-token-edit-border-color" value="#007bff" style="width: 44px; height: 32px; border: 1px solid var(--color-border-subtle); border-radius: 4px; padding: 0; cursor: pointer; background: none;">
                        </div>
                        <div class="form-group w-50" style="margin-bottom: 0;">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                                <label style="font-size: 0.72rem; color: var(--color-text-secondary);">Thickness</label>
                                <span id="val-pc-token-edit-border-width" style="font-family: monospace; font-size: 0.75rem; color: var(--color-gold-base);">3px</span>
                            </div>
                            <input type="range" id="pc-token-edit-border-width" min="1" max="8" step="1" value="3" style="width: 100%; cursor: pointer;">
                        </div>
                    </div>
                </div>

                <!-- Aura Settings Section -->
                <div class="form-group border-top-subtle pt-3 mt-3">
                    <h4 style="margin: 0 0 12px 0; font-size: 0.9rem; color: var(--color-gold-base); font-family: var(--font-heading); display: flex; align-items: center; justify-content: space-between;">
                        <span><i class="fa-solid fa-circle-nodes"></i> Token Auras</span>
                        <button type="button" id="btn-pc-token-add-aura" class="btn btn-secondary btn-xxs" style="padding: 4px 8px; font-size: 0.72rem;">
                            <i class="fa-solid fa-plus"></i> Add Aura
                        </button>
                    </h4>
                    <div id="pc-token-auras-list" style="margin-top: 10px; max-height: 260px; overflow-y: auto; padding-right: 4px; display: flex; flex-direction: column; gap: 8px;">
                        <!-- Auras dynamically rendered here -->
                    </div>
                </div>

                <!-- Token Visual Effects Section -->
                <div class="form-group border-top-subtle pt-3 mt-3">
                    <h4 style="margin: 0 0 12px 0; font-size: 0.9rem; color: var(--color-gold-base); font-family: var(--font-heading); display: flex; align-items: center; gap: 8px;">
                        <i class="fa-solid fa-wand-magic-sparkles"></i> Token Visual Effects
                    </h4>
                    
                    <div class="flex-row" style="gap: 4px; margin-bottom: 12px;">
                        <button type="button" id="tab-btn-pc-fx-overlay" class="btn btn-secondary btn-xxs active" style="flex: 1; padding: 4px 0; font-size: 0.7rem; border-radius: 4px;">Overlay</button>
                        <button type="button" id="tab-btn-pc-fx-vignette" class="btn btn-secondary btn-xxs" style="flex: 1; padding: 4px 0; font-size: 0.7rem; border-radius: 4px;">Vignette</button>
                        <button type="button" id="tab-btn-pc-fx-shadow" class="btn btn-secondary btn-xxs" style="flex: 1; padding: 4px 0; font-size: 0.7rem; border-radius: 4px;">Shadow</button>
                    </div>
                    
                    <!-- Overlay FX Panel -->
                    <div id="panel-pc-fx-overlay" class="fx-panel" style="display: flex; flex-direction: column; gap: 8px;">
                        <div class="config-setting">
                            <label>Enable Color Overlay</label>
                            <input type="checkbox" id="pc-token-edit-fx-overlay-enabled" style="cursor: pointer; width: 14px; height: 14px;">
                        </div>
                        <div id="pc-fx-overlay-details" class="vtt-hidden">
                            <div class="config-setting">
                                <label>Overlay Opacity</label>
                                <div style="display: flex; align-items: center; gap: 8px; width: 150px;">
                                    <input type="range" id="pc-token-edit-fx-overlay-opacity" min="0.05" max="0.9" step="0.05" value="0.3" style="flex: 1; cursor: pointer;">
                                    <span id="val-pc-fx-overlay-opacity" style="font-family: monospace; font-size: 0.8rem; font-weight: bold; width: 36px; text-align: right;">30%</span>
                                </div>
                            </div>
                            <div class="form-group mt-2">
                                <label style="font-size: 0.72rem; color: var(--color-text-secondary);">Overlay Color</label>
                                <div style="display: flex; align-items: center; gap: 12px; margin-top: 6px;">
                                    <input type="color" id="pc-token-edit-fx-overlay-color" value="#007bff" style="width: 44px; height: 32px; border: 1px solid var(--color-border-subtle); border-radius: 4px; padding: 0; cursor: pointer; background: none;">
                                </div>
                            </div>
                        </div>
                    </div>
                    
                    <!-- Vignette FX Panel -->
                    <div id="panel-pc-fx-vignette" class="fx-panel vtt-hidden" style="display: flex; flex-direction: column; gap: 8px;">
                        <div class="config-setting">
                            <label>Enable Border Vignette</label>
                            <input type="checkbox" id="pc-token-edit-fx-vignette-enabled" style="cursor: pointer; width: 14px; height: 14px;">
                        </div>
                        <div id="pc-fx-vignette-details" class="vtt-hidden">
                            <div class="config-setting">
                                <label>Vignette Depth</label>
                                <div style="display: flex; align-items: center; gap: 8px; width: 150px;">
                                    <input type="range" id="pc-token-edit-fx-vignette-opacity" min="0.1" max="1.0" step="0.05" value="0.6" style="flex: 1; cursor: pointer;">
                                    <span id="val-pc-fx-vignette-opacity" style="font-family: monospace; font-size: 0.8rem; font-weight: bold; width: 36px; text-align: right;">60%</span>
                                </div>
                            </div>
                            <div class="form-group mt-2">
                                <label style="font-size: 0.72rem; color: var(--color-text-secondary);">Vignette Color</label>
                                <div style="display: flex; align-items: center; gap: 12px; margin-top: 6px;">
                                    <input type="color" id="pc-token-edit-fx-vignette-color" value="#000000" style="width: 44px; height: 32px; border: 1px solid var(--color-border-subtle); border-radius: 4px; padding: 0; cursor: pointer; background: none;">
                                </div>
                            </div>
                        </div>
                    </div>
                    
                    <!-- Shadow FX Panel -->
                    <div id="panel-pc-fx-shadow" class="fx-panel vtt-hidden" style="display: flex; flex-direction: column; gap: 8px;">
                        <div class="config-setting">
                            <label>Enable Floor Shadow</label>
                            <input type="checkbox" id="pc-token-edit-fx-shadow-enabled" style="cursor: pointer; width: 14px; height: 14px;">
                        </div>
                        <div id="pc-fx-shadow-details" class="vtt-hidden">
                            <div class="flex-row">
                                <div class="form-group w-50" style="margin-bottom: 0;">
                                    <label style="font-size: 0.72rem; color: var(--color-text-secondary);">Shadow Blur (px)</label>
                                    <input type="number" id="pc-token-edit-fx-shadow-blur" min="0" max="40" value="12" style="width: 100%; font-size: 0.8rem; padding: 4px 8px;">
                                </div>
                                <div class="form-group w-50" style="margin-bottom: 0;">
                                    <label style="font-size: 0.72rem; color: var(--color-text-secondary);">Shadow Offset (px)</label>
                                    <input type="number" id="pc-token-edit-fx-shadow-offset" min="-20" max="20" value="4" style="width: 100%; font-size: 0.8rem; padding: 4px 8px;">
                                </div>
                            </div>
                            <div class="form-group mt-2">
                                <label style="font-size: 0.72rem; color: var(--color-text-secondary);">Shadow Color & Opacity</label>
                                <div style="display: flex; align-items: center; gap: 12px; margin-top: 6px;">
                                    <input type="color" id="pc-token-edit-fx-shadow-color" value="#000000" style="width: 44px; height: 32px; border: 1px solid var(--color-border-subtle); border-radius: 4px; padding: 0; cursor: pointer; background: none;">
                                    <div style="display: flex; align-items: center; gap: 8px; flex: 1;">
                                        <input type="range" id="pc-token-edit-fx-shadow-opacity" min="0.1" max="1.0" step="0.05" value="0.7" style="flex: 1; cursor: pointer;">
                                        <span id="val-pc-fx-shadow-opacity" style="font-family: monospace; font-size: 0.8rem; font-weight: bold; width: 36px; text-align: right;">70%</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div style="padding:12px 16px; border-top:1px solid var(--color-border-subtle); display:flex; justify-content:flex-end; background:rgba(0,0,0,0.2);">
                <button id="modal-pc-token-edit-save" class="btn btn-primary">Save Changes</button>
            </div>
        </div>
    `,document.body.appendChild(a),setupPlayerTokenEditListeners(t)}export function openPlayerTokenEditModal(t,a={}){if(ensurePlayerTokenEditModalExists(a),!t)return;const i=document.getElementById("pc-token-edit-size"),c=document.getElementById("pc-token-edit-sight");i&&(i.value=t.tokenSize||1),c&&(c.value=t.tokenSight!==void 0?t.tokenSight:0),x=(t.tokenAuras||[]).map((h,E)=>({...h,enabled:h.enabled!==void 0?h.enabled:!0,name:h.name||"",isExpanded:E===0})),renderPlayerAuraList();const s=document.getElementById("pc-token-edit-fx-overlay-enabled"),p=document.getElementById("pc-token-edit-fx-overlay-opacity"),e=document.getElementById("val-pc-fx-overlay-opacity"),n=document.getElementById("pc-token-edit-fx-overlay-color"),d=document.getElementById("pc-fx-overlay-details");s&&(s.checked=!!t.fxOverlayEnabled),p&&(p.value=t.fxOverlayOpacity!==void 0?t.fxOverlayOpacity:.3),e&&(e.textContent=`${Math.round((t.fxOverlayOpacity!==void 0?t.fxOverlayOpacity:.3)*100)}%`),n&&(n.value=t.fxOverlayColor||"#007bff"),d&&(t.fxOverlayEnabled?d.classList.remove("vtt-hidden"):d.classList.add("vtt-hidden"));const o=document.getElementById("pc-token-edit-fx-vignette-enabled"),y=document.getElementById("pc-token-edit-fx-vignette-opacity"),l=document.getElementById("val-pc-fx-vignette-opacity"),f=document.getElementById("pc-token-edit-fx-vignette-color"),r=document.getElementById("pc-fx-vignette-details");o&&(o.checked=!!t.fxVignetteEnabled),y&&(y.value=t.fxVignetteOpacity!==void 0?t.fxVignetteOpacity:.6),l&&(l.textContent=`${Math.round((t.fxVignetteOpacity!==void 0?t.fxVignetteOpacity:.6)*100)}%`),f&&(f.value=t.fxVignetteColor||"#000000"),r&&(t.fxVignetteEnabled?r.classList.remove("vtt-hidden"):r.classList.add("vtt-hidden"));const u=document.getElementById("pc-token-edit-fx-shadow-enabled"),g=document.getElementById("pc-token-edit-fx-shadow-blur"),b=document.getElementById("pc-token-edit-fx-shadow-offset"),v=document.getElementById("pc-token-edit-fx-shadow-color"),w=document.getElementById("pc-token-edit-fx-shadow-opacity"),k=document.getElementById("val-pc-fx-shadow-opacity"),m=document.getElementById("pc-fx-shadow-details");u&&(u.checked=!!t.fxShadowEnabled),g&&(g.value=t.fxShadowBlur!==void 0?t.fxShadowBlur:12),b&&(b.value=t.fxShadowOffset!==void 0?t.fxShadowOffset:4),v&&(v.value=t.fxShadowColor||"#000000"),w&&(w.value=t.fxShadowOpacity!==void 0?t.fxShadowOpacity:.7),k&&(k.textContent=`${Math.round((t.fxShadowOpacity!==void 0?t.fxShadowOpacity:.7)*100)}%`),m&&(t.fxShadowEnabled?m.classList.remove("vtt-hidden"):m.classList.add("vtt-hidden")),B(t.tokenBorder||{}),renderPlayerTokenGallery(a),document.getElementById("modal-pc-token-edit")?.classList.remove("vtt-hidden"),document.getElementById("modal-pc-token-edit-overlay")?.classList.remove("vtt-hidden")}function I(t={}){const a=t||{},i=document.getElementById("pc-token-edit-border-shape"),c=document.getElementById("pc-token-edit-border-style"),s=document.getElementById("pc-token-edit-frame-preset"),p=document.getElementById("pc-token-edit-border-color"),e=document.getElementById("pc-token-edit-border-width"),n=e?parseInt(e.value,10):NaN;return{shape:i?.value||a.shape||"circle",style:c?.value||a.style||"solid",framePreset:s?.value||a.framePreset||"none",color:p?.value||a.color||"#007bff",width:Number.isNaN(n)?a.width!==void 0?a.width:3:n}}function B(t={}){const a=t||{},i=document.getElementById("pc-token-edit-border-shape"),c=document.getElementById("pc-token-edit-border-style"),s=document.getElementById("pc-token-edit-frame-preset"),p=document.getElementById("pc-token-edit-frame-group"),e=document.getElementById("pc-token-edit-border-color"),n=document.getElementById("pc-token-edit-border-width"),d=document.getElementById("val-pc-token-edit-border-width");i&&(i.value=a.shape||"circle"),c&&(c.value=a.style||"solid"),s&&(s.value=a.framePreset||"none"),p&&p.classList.toggle("vtt-hidden",(a.style||"solid")!=="frame"),e&&(e.value=a.color||"#007bff");const o=a.width!==void 0?a.width:3;n&&(n.value=o),d&&(d.textContent=`${o}px`)}
