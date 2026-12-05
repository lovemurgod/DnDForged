import{traceTokenCanvasPath as X}from"./vtt-canvas-token-borders.js?v=mxar9jwy";import{getSafeVttUrl as q}from"../../vtt-utils.js?v=mxar9jwy";let te=null;export function openTokenCropper(T={}){const{sourceUrl:P,initialFraming:h={},initialBorder:w={},tokenName:A="Token",onSave:_=()=>{}}=T;if(!P)return;const $=q(P)||P;N();const W=document.getElementById("modal-token-cropper"),I=document.getElementById("modal-token-cropper-overlay");if(!W||!I)return;const e={img:new Image,imgLoaded:!1,sourceUrl:$,scale:h.scale!==void 0?h.scale:1,offsetX:h.offsetX!==void 0?h.offsetX:0,offsetY:h.offsetY!==void 0?h.offsetY:0,rotation:h.rotation!==void 0?h.rotation:0,shape:w.shape||"circle",borderStyle:w.style||"solid",framePreset:w.framePreset||"none",borderColor:w.color||"#007bff",borderWidth:w.width!==void 0?w.width:3,isDragging:!1,dragStartX:0,dragStartY:0,baseOffsetX:0,baseOffsetY:0},f=document.getElementById("token-cropper-canvas"),r=f.getContext("2d"),i=360;f.width=i,f.height=i;const m=document.getElementById("token-cropper-zoom"),c=document.getElementById("token-cropper-zoom-val"),E=document.getElementById("token-cropper-shape"),B=document.getElementById("token-cropper-border-style"),k=document.getElementById("token-cropper-frame-preset-group"),D=document.getElementById("token-cropper-frame-preset"),z=document.getElementById("token-cropper-border-color"),H=document.getElementById("token-cropper-border-width"),R=document.getElementById("token-cropper-border-width-val");m&&(m.value=e.scale),c&&(c.textContent=`${Math.round(e.scale*100)}%`),E&&(E.value=e.shape),B&&(B.value=e.borderStyle),D&&(D.value=e.framePreset),z&&(z.value=e.borderColor),H&&(H.value=e.borderWidth),R&&(R.textContent=`${e.borderWidth}px`),k&&k.classList.toggle("vtt-hidden",e.borderStyle!=="frame");const n=()=>{r.clearRect(0,0,i,i);const t=12;for(let d=0;d<i;d+=t)for(let p=0;p<i;p+=t)r.fillStyle=(p/t+d/t)%2===0?"#181b20":"#22262d",r.fillRect(p,d,t,t);const o=i/2,a=i/2,l=i*.44;if(e.imgLoaded){r.save(),r.translate(o+e.offsetX,a+e.offsetY),e.rotation&&r.rotate(e.rotation*Math.PI/180),r.scale(e.scale,e.scale);const d=e.img.naturalWidth||100,p=e.img.naturalHeight||100,S=l*2;let b,v;d>=p?(v=S,b=d/p*S):(b=S,v=p/d*S),r.drawImage(e.img,-b/2,-v/2,b,v),r.restore()}const s=document.createElement("canvas");s.width=i,s.height=i;const y=s.getContext("2d");y.fillStyle="rgba(0, 0, 0, 0.65)",y.fillRect(0,0,i,i),y.globalCompositeOperation="destination-out",X(y,o,a,l,e.shape),y.fill(),r.drawImage(s,0,0),e.borderStyle!=="none"&&(r.save(),r.strokeStyle=e.borderColor,r.lineWidth=e.borderWidth,e.borderStyle==="dashed"?r.setLineDash([8,6]):e.borderStyle==="glow"&&(r.shadowColor=e.borderColor,r.shadowBlur=10),X(r,o,a,l,e.shape),r.stroke(),e.borderStyle==="double"&&(r.lineWidth=Math.max(1,e.borderWidth*.5),X(r,o,a,l-e.borderWidth-2,e.shape),r.stroke()),r.restore())};if(/\.(mp4|webm|ogg|m4v|mov)(\?|$)/i.test(e.sourceUrl||"")){const t=document.createElement("video");t.crossOrigin="anonymous",t.muted=!0,t.playsInline=!0,t.preload="auto",t.onloadeddata=()=>{try{t.currentTime=Math.min(.1,t.duration||0)}catch{}},t.onseeked=()=>{try{const o=document.createElement("canvas");o.width=t.videoWidth||360,o.height=t.videoHeight||360,o.getContext("2d").drawImage(t,0,0,o.width,o.height),e.img.onload=()=>{e.imgLoaded=!0,n()},e.img.src=o.toDataURL("image/png")}catch(o){console.warn("Token Cropper: Failed to extract video frame:",o),n()}},t.onerror=()=>{console.warn("Token Cropper: Failed to load video source:",e.sourceUrl),n()},t.src=e.sourceUrl}else{let t=!1;e.img.crossOrigin="anonymous",e.img.onload=()=>{e.imgLoaded=!0,n()},e.img.onerror=()=>{if(!t){t=!0,e.img.removeAttribute("crossorigin"),e.img.src=e.sourceUrl;return}console.warn("Token Cropper: Failed to load source image:",e.sourceUrl),n()},e.img.src=e.sourceUrl}const O=t=>{e.isDragging=!0,e.dragStartX=t.clientX||t.touches?.[0]?.clientX||0,e.dragStartY=t.clientY||t.touches?.[0]?.clientY||0,e.baseOffsetX=e.offsetX,e.baseOffsetY=e.offsetY,f.style.cursor="grabbing"},Y=t=>{if(!e.isDragging)return;const o=t.clientX||t.touches?.[0]?.clientX||0,a=t.clientY||t.touches?.[0]?.clientY||0;e.offsetX=e.baseOffsetX+(o-e.dragStartX),e.offsetY=e.baseOffsetY+(a-e.dragStartY),n()},F=()=>{e.isDragging=!1,f.style.cursor="grab"};f.onmousedown=O,window.addEventListener("mousemove",Y),window.addEventListener("mouseup",F),f.ontouchstart=O,window.addEventListener("touchmove",Y),window.addEventListener("touchend",F),f.onwheel=t=>{t.preventDefault();const o=t.deltaY<0?.08:-.08;e.scale=Math.max(.4,Math.min(4,e.scale+o)),m&&(m.value=e.scale),c&&(c.textContent=`${Math.round(e.scale*100)}%`),n()},m.oninput=t=>{e.scale=parseFloat(t.target.value)||1,c&&(c.textContent=`${Math.round(e.scale*100)}%`),n()},E.onchange=t=>{e.shape=t.target.value,e.shape!=="circle"&&e.borderStyle==="frame"&&(e.borderStyle="solid",B&&(B.value="solid"),k&&k.classList.add("vtt-hidden")),n()},B.onchange=t=>{e.borderStyle=t.target.value,e.borderStyle==="frame"&&(e.shape="circle",E&&(E.value="circle")),k&&k.classList.toggle("vtt-hidden",e.borderStyle!=="frame"),n()},D.onchange=t=>{e.framePreset=t.target.value,n()},z.oninput=t=>{e.borderColor=t.target.value,n()},H.oninput=t=>{e.borderWidth=parseInt(t.target.value)||3,R&&(R.textContent=`${e.borderWidth}px`),n()},document.querySelectorAll(".token-cropper-swatch").forEach(t=>{t.onclick=()=>{const o=t.dataset.color;o&&(e.borderColor=o,z.value=o,n())}}),document.getElementById("btn-cropper-focus-face").onclick=()=>{e.offsetX=0,e.offsetY=i*.18,e.scale=Math.max(1.15,e.scale),m&&(m.value=e.scale),c&&(c.textContent=`${Math.round(e.scale*100)}%`),n()},document.getElementById("btn-cropper-center").onclick=()=>{e.offsetX=0,e.offsetY=0,n()},document.getElementById("btn-cropper-fit").onclick=()=>{e.offsetX=0,e.offsetY=0,e.scale=1,m&&(m.value=1),c&&(c.textContent="100%"),n()},document.getElementById("btn-cropper-rotate-ccw").onclick=()=>{e.rotation=(e.rotation-90+360)%360,n()},document.getElementById("btn-cropper-rotate-cw").onclick=()=>{e.rotation=(e.rotation+90)%360,n()};const U=()=>{W.classList.add("vtt-hidden"),I.classList.add("vtt-hidden"),window.removeEventListener("mousemove",Y),window.removeEventListener("mouseup",F),window.removeEventListener("touchmove",Y),window.removeEventListener("touchend",F)};document.getElementById("btn-cropper-cancel").onclick=U,document.getElementById("btn-cropper-close").onclick=U,I.onclick=U,document.getElementById("btn-cropper-apply").onclick=async()=>{const t=document.getElementById("btn-cropper-apply"),o=t.innerHTML;t.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> Saving...',t.disabled=!0;try{const a=document.createElement("canvas"),l=512;a.width=l,a.height=l;const s=a.getContext("2d"),y=l/2,d=l/2,p=l/2,S=(f.width||360)*.44,b=l/(S*2);if(s.save(),X(s,y,d,p,e.shape),s.clip(),e.imgLoaded){s.translate(y+e.offsetX*b,d+e.offsetY*b),e.rotation&&s.rotate(e.rotation*Math.PI/180),s.scale(e.scale*b,e.scale*b);const g=e.img.naturalWidth||100,L=e.img.naturalHeight||100,C=l;let u,x;g>=L?(x=C,u=g/L*C):(u=C,x=L/g*C),s.drawImage(e.img,-u/2,-x/2,u,x)}s.restore();let v=null;if(e.imgLoaded)try{v=await new Promise(g=>a.toBlob(g,"image/png"))}catch{console.warn("Token Cropper: Canvas baking skipped (tainted/unsupported media), saving framing metadata only.")}let M=e.sourceUrl;if(v){const g=new FormData,L=(A||"token").replace(/[^a-zA-Z0-9_-]/g,"_").toLowerCase();g.append("file",v,`${L}_token_${Date.now()}.png`);const C=typeof window<"u"&&typeof window.vttAuthHeaders=="function"?window.vttAuthHeaders():window.VTT?.gmSessionToken?{"x-gm-token":window.VTT.gmSessionToken}:{};try{const u=await fetch("/api/assets/upload",{method:"POST",headers:C,body:g});if(u.ok){const x=await u.json();x.url&&(M=x.url)}else{console.warn("Token Cropper: Upload failed with status",u.status,"falling back to data URL");try{M=a.toDataURL("image/png")}catch{}}}catch(u){console.warn("Token Cropper: Upload failed, falling back to data URL",u);try{M=a.toDataURL("image/png")}catch{}}}const G={scale:e.scale,offsetX:e.offsetX,offsetY:e.offsetY,rotation:e.rotation,originalUrl:e.sourceUrl},V={shape:e.shape,style:e.borderStyle,framePreset:e.framePreset,color:e.borderColor,width:e.borderWidth};_({url:M,originalUrl:e.sourceUrl,framing:G,border:V}),U()}catch(a){alert("Failed to crop token: "+a.message)}finally{t.innerHTML=o,t.disabled=!1}},W.classList.remove("vtt-hidden"),I.classList.remove("vtt-hidden"),n()}function N(){if(document.getElementById("modal-token-cropper"))return;const T=document.createElement("div");T.innerHTML=`
        <div id="modal-token-cropper-overlay" class="vtt-sheet-submodal-overlay vtt-hidden" style="z-index: 10050;"></div>
        <div id="modal-token-cropper" class="vtt-sheet-submodal vtt-hidden glassmorphism" style="z-index: 10051; max-width: 680px; width: 92vw; padding: 0; border-radius: 8px; box-shadow: 0 10px 40px rgba(0,0,0,0.85); border: 1px solid var(--color-border-subtle);">
            <!-- Header -->
            <div style="padding: 14px 18px; border-bottom: 1px solid var(--color-border-subtle); display: flex; justify-content: space-between; align-items: center; background: rgba(0,0,0,0.3);">
                <h3 style="margin: 0; color: var(--color-gold-base); font-size: 1.1rem; display: flex; align-items: center; gap: 8px;">
                    <i class="fa-solid fa-crop"></i> Token Cropper & Framing Studio
                </h3>
                <button type="button" id="btn-cropper-close" style="background: none; border: none; color: var(--color-text-muted); font-size: 1.2rem; cursor: pointer;">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>

            <!-- Body: Left Canvas & Right Controls -->
            <div style="display: flex; flex-wrap: wrap; padding: 16px; gap: 16px; overflow-y: auto; max-height: calc(85vh - 120px);">
                <!-- Left: Canvas Viewport -->
                <div style="display: flex; flex-direction: column; align-items: center; gap: 8px; flex: 1; min-width: 280px;">
                    <div style="position: relative; width: 360px; height: 360px; max-width: 100%; aspect-ratio: 1/1; border-radius: 6px; overflow: hidden; border: 1px solid var(--color-border-subtle); box-shadow: 0 4px 16px rgba(0,0,0,0.5);">
                        <canvas id="token-cropper-canvas" style="width: 100%; height: 100%; cursor: grab; display: block; touch-action: none;"></canvas>
                        <div style="position: absolute; bottom: 8px; left: 8px; background: rgba(0,0,0,0.75); color: #ccc; font-size: 0.7rem; padding: 2px 6px; border-radius: 4px; pointer-events: none;">
                            <i class="fa-solid fa-arrows-up-down-left-right"></i> Drag to pan \xB7 Scroll to zoom
                        </div>
                    </div>

                    <!-- Alignment Presets & Rotation -->
                    <div style="display: flex; gap: 6px; width: 100%; max-width: 360px;">
                        <button type="button" id="btn-cropper-focus-face" class="btn btn-secondary btn-xs" style="flex: 1;" title="Center character face in upper frame">
                            <i class="fa-solid fa-user"></i> Focus Face
                        </button>
                        <button type="button" id="btn-cropper-center" class="btn btn-secondary btn-xs" style="flex: 1;">
                            <i class="fa-solid fa-crosshairs"></i> Center
                        </button>
                        <button type="button" id="btn-cropper-fit" class="btn btn-secondary btn-xs" style="flex: 1;">
                            <i class="fa-solid fa-compress"></i> Fit
                        </button>
                        <button type="button" id="btn-cropper-rotate-ccw" class="btn btn-secondary btn-xs" style="padding: 4px 8px;" title="Rotate 90\xB0 Counter-Clockwise">
                            <i class="fa-solid fa-rotate-left"></i>
                        </button>
                        <button type="button" id="btn-cropper-rotate-cw" class="btn btn-secondary btn-xs" style="padding: 4px 8px;" title="Rotate 90\xB0 Clockwise">
                            <i class="fa-solid fa-rotate-right"></i>
                        </button>
                    </div>
                </div>

                <!-- Right: Framing & Border Controls -->
                <div style="flex: 1; min-width: 260px; display: flex; flex-direction: column; gap: 12px;">
                    <!-- Zoom Slider -->
                    <div class="form-group" style="margin: 0;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                            <label style="font-size: 0.8rem; font-weight: bold; margin: 0;">Zoom Level</label>
                            <span id="token-cropper-zoom-val" style="font-family: monospace; font-size: 0.8rem; color: var(--color-gold-base);">100%</span>
                        </div>
                        <input type="range" id="token-cropper-zoom" min="0.4" max="4.0" step="0.05" value="1.0" style="width: 100%; cursor: pointer;">
                    </div>

                    <!-- Border Shape -->
                    <div class="form-group" style="margin: 0;">
                        <label style="font-size: 0.8rem; font-weight: bold; margin-bottom: 4px; display: block;">Token Shape</label>
                        <select id="token-cropper-shape" style="width: 100%; font-size: 0.85rem; padding: 6px 8px;">
                            <option value="circle">Circle (Standard Round)</option>
                            <option value="squircle">Squircle (Rounded Square)</option>
                            <option value="square">Square (Grid Aligned)</option>
                            <option value="hexagon">Hexagon (Tactical / Sci-Fi)</option>
                            <option value="octagon">Octagon (Fortified / Boss)</option>
                            <option value="shield">Shield (Knight / Crest)</option>
                        </select>
                    </div>

                    <!-- Border Style -->
                    <div class="form-group" style="margin: 0;">
                        <label style="font-size: 0.8rem; font-weight: bold; margin-bottom: 4px; display: block;">Border Style</label>
                        <select id="token-cropper-border-style" style="width: 100%; font-size: 0.85rem; padding: 6px 8px;">
                            <option value="solid">Solid Line</option>
                            <option value="double">Double Ring</option>
                            <option value="dashed">Dashed Line</option>
                            <option value="glow">Neon Glow</option>
                            <option value="frame">Thematic Fantasy Frame</option>
                            <option value="none">Borderless</option>
                        </select>
                    </div>

                    <!-- Thematic Frame Presets (Conditional) -->
                    <div id="token-cropper-frame-preset-group" class="form-group vtt-hidden" style="margin: 0;">
                        <label style="font-size: 0.8rem; font-weight: bold; margin-bottom: 4px; display: block; color: var(--color-gold-base);">Thematic Frame Preset</label>
                        <select id="token-cropper-frame-preset" style="width: 100%; font-size: 0.85rem; padding: 6px 8px;">
                            <option value="ornate_gold">\u2728 Ornate Gold Filigree</option>
                            <option value="silver_mithral">\u{1F6E1}\uFE0F Mithral Silver Ring</option>
                            <option value="gothic_iron">\u26D3\uFE0F Gothic Spiked Iron</option>
                            <option value="arcane_runic">\u{1F52E} Glowing Arcane Runes</option>
                            <option value="legendary_crown">\u{1F451} Legendary Boss Crown</option>
                        </select>
                    </div>

                    <!-- Border Color & Quick Swatches -->
                    <div class="form-group" style="margin: 0;">
                        <label style="font-size: 0.8rem; font-weight: bold; margin-bottom: 4px; display: block;">Border Color</label>
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <input type="color" id="token-cropper-border-color" value="#007bff" style="width: 40px; height: 32px; border: 1px solid var(--color-border-subtle); border-radius: 4px; cursor: pointer; background: none; padding: 0;">
                            <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                                <button type="button" class="token-cropper-swatch" data-color="#007bff" style="width: 22px; height: 22px; border-radius: 50%; background: #007bff; border: 1px solid #fff; cursor: pointer;" title="Player Blue"></button>
                                <button type="button" class="token-cropper-swatch" data-color="#dc3545" style="width: 22px; height: 22px; border-radius: 50%; background: #dc3545; border: 1px solid #fff; cursor: pointer;" title="Hostile Red"></button>
                                <button type="button" class="token-cropper-swatch" data-color="#eab308" style="width: 22px; height: 22px; border-radius: 50%; background: #eab308; border: 1px solid #fff; cursor: pointer;" title="Neutral Yellow"></button>
                                <button type="button" class="token-cropper-swatch" data-color="#22c55e" style="width: 22px; height: 22px; border-radius: 50%; background: #22c55e; border: 1px solid #fff; cursor: pointer;" title="Friendly Green"></button>
                                <button type="button" class="token-cropper-swatch" data-color="#d4af37" style="width: 22px; height: 22px; border-radius: 50%; background: #d4af37; border: 1px solid #fff; cursor: pointer;" title="Gold"></button>
                                <button type="button" class="token-cropper-swatch" data-color="#a855f7" style="width: 22px; height: 22px; border-radius: 50%; background: #a855f7; border: 1px solid #fff; cursor: pointer;" title="Purple"></button>
                            </div>
                        </div>
                    </div>

                    <!-- Border Width Slider -->
                    <div class="form-group" style="margin: 0;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                            <label style="font-size: 0.8rem; font-weight: bold; margin: 0;">Border Thickness</label>
                            <span id="token-cropper-border-width-val" style="font-family: monospace; font-size: 0.8rem; color: var(--color-gold-base);">3px</span>
                        </div>
                        <input type="range" id="token-cropper-border-width" min="1" max="8" step="1" value="3" style="width: 100%; cursor: pointer;">
                    </div>
                </div>
            </div>

            <!-- Footer Buttons -->
            <div style="padding: 12px 18px; border-top: 1px solid var(--color-border-subtle); background: rgba(0,0,0,0.3); display: flex; justify-content: flex-end; gap: 10px;">
                <button type="button" id="btn-cropper-cancel" class="btn btn-secondary">Cancel</button>
                <button type="button" id="btn-cropper-apply" class="btn btn-primary" style="display: flex; align-items: center; gap: 6px;">
                    <i class="fa-solid fa-check"></i> Apply & Save Token
                </button>
            </div>
        </div>
    `,document.body.appendChild(T)}
