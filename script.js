let moleculeData = [];
let globalMetadata = {};
let currentMolMetadata = null; 
let animationId = null;
let revealProgress = 0;
let revealStartTimestamp = 0;
let isTouch = false; 

let mouseX = -1;
let mouseY = -1;
let hoveredIndex = -1; 
let lockedIndex = -1; 
let isPdfMode = true; 
let overallMax = 1.0; 

let spectraData = {
    gt: { base: null, max: 2.0, currentScale: 1.0, color: '#ffffff' },
    schnet: { base: null, max: 5.5, currentScale: 1.0, color: '#ff0055' },
    gat: { base: null, max: 6.2, currentScale: 1.0, color: '#00f0ff' }
};

document.addEventListener("DOMContentLoaded", async () => {
    const toggle = document.getElementById('mode-toggle');
    isPdfMode = toggle.checked; 
    
    const leftLabel = document.getElementById('y-label-left');
    leftLabel.textContent = isPdfMode ? "PROBABILITY DENSITY" : "INTENSITY";

    try {
        const response = await fetch('metadata.json');
        globalMetadata = await response.json();
        
        moleculeData = Object.entries(globalMetadata).map(([id, info]) => ({
            id: id,
            unicode: info.chemical_formula.unicode,
            ascii: info.chemical_formula.ascii,
            molblock: info.molblock
        }));
        
        moleculeData.sort((a, b) => {
            const chunkRegex = /([a-zA-Z]+)|([0-9]+)/g;
            const aChunks = a.ascii.match(chunkRegex) || [];
            const bChunks = b.ascii.match(chunkRegex) || [];
            for(let i=0; i < Math.min(aChunks.length, bChunks.length); i++) {
                let isNumA = /^[0-9]+$/.test(aChunks[i]);
                let isNumB = /^[0-9]+$/.test(bChunks[i]);
                if (isNumA && isNumB) {
                    let diff = parseInt(aChunks[i], 10) - parseInt(bChunks[i], 10);
                    if (diff !== 0) return diff;
                } else {
                    let comp = aChunks[i].localeCompare(bChunks[i]);
                    if (comp !== 0) return comp;
                }
            }
            return aChunks.length - bChunks.length;
        });
        
        renderList(moleculeData);
        setupSearch();
    } catch (error) {
        console.error("Error loading metadata:", error);
    }

    window.addEventListener('resize', () => {
        resizeCanvas();
        syncLayout();
    });
    
    toggle.addEventListener('change', (e) => {
        isPdfMode = e.target.checked;
        const topTick = document.getElementById('y-val-max');
        
        if (isPdfMode) {
            leftLabel.textContent = "PROBABILITY DENSITY";
            topTick.textContent = "1.00";
        } else {
            leftLabel.textContent = "INTENSITY";
            topTick.textContent = overallMax.toFixed(2);
        }
    });

    const canvas = document.getElementById('spectrum-canvas');
    
    canvas.addEventListener('mousemove', (e) => {
        const rect = canvas.getBoundingClientRect();
        mouseX = e.clientX - rect.left;
        mouseY = e.clientY - rect.top;
    });
    
    canvas.addEventListener('mouseleave', () => { 
        
        if (lockedIndex === -1) {
            mouseX = -1; 
            mouseY = -1; 
            hoveredIndex = -1; 
        }
    });

    canvas.addEventListener('click', () => {
        if (hoveredIndex !== -1) {
            lockedIndex = (lockedIndex === hoveredIndex) ? -1 : hoveredIndex;
        } else {
            lockedIndex = -1;
            
            mouseX = -1;
            mouseY = -1;
        }
    });

    
    const handleTouchInput = (e) => {
        if (e.touches.length > 0) {
            isTouch = true;
            const rect = canvas.getBoundingClientRect();
            mouseX = e.touches[0].clientX - rect.left;
            mouseY = e.touches[0].clientY - rect.top;
        }
    };

    canvas.addEventListener('touchstart', (e) => {
        handleTouchInput(e);
    }, { passive: true });

    canvas.addEventListener('touchmove', (e) => {
        if (e.cancelable) e.preventDefault(); 
        handleTouchInput(e);
    }, { passive: false });

    canvas.addEventListener('touchend', () => {
        
        
        setTimeout(() => { isTouch = false; }, 50);
    });
});


function selectRandomMolecule() {
    if (!moleculeData || moleculeData.length === 0) return;
    const randomIndex = Math.floor(Math.random() * moleculeData.length);
    const randomMol = moleculeData[randomIndex];
    
    
    const listItems = document.querySelectorAll('.molecule-list li');
    let targetElement = null;
    listItems.forEach(li => {
        if (li.getAttribute('onclick').includes(`'${randomMol.id}'`)) {
            targetElement = li;
        }
    });

    if (targetElement) {
        targetElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
        selectMolecule(randomMol.id, targetElement);
    }
}

function toggleInfoModal() {
    const modal = document.getElementById('info-modal');
    const overlay = document.getElementById('info-overlay');
    modal.classList.toggle('hidden');
    overlay.classList.toggle('hidden');
}


function toggleLock(key) {
    lockedIndex = (lockedIndex === key) ? -1 : key;
    hoveredIndex = key; 
}

function setupSearch() {
    const searchBox = document.getElementById('search-box');
    searchBox.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        const filteredData = moleculeData.filter(m => 
            m.ascii.toLowerCase().includes(query) || 
            m.unicode.toLowerCase().includes(query) || 
            m.id.toLowerCase().includes(query)
        );
        renderList(filteredData);
    });
}

function renderList(dataToRender) {
    const listElement = document.getElementById('molecule-list');
    listElement.innerHTML = dataToRender.map(m => `
        <li onclick="selectMolecule('${m.id}', this)">
            <div class="mol-info">
                <span class="formula">${m.unicode}</span>
                <span class="csd">(${m.id})</span>
            </div>
            <img src="molecules/${m.id}.svg" class="mol-thumb" alt="${m.unicode}" loading="lazy" onerror="this.style.display='none'"/>
        </li>
    `).join('');
}

function syncLayout() {
    const yAxis = document.querySelector('.y-axis');
    const yMinTick = document.getElementById('y-val-min');
    const yMaxTick = document.getElementById('y-val-max');
    const ez = document.querySelector('.emanation-zone');
    
    if (yAxis && yMinTick && yMaxTick && ez) {
        const ezRect = ez.getBoundingClientRect();
        const rMin = yMinTick.getBoundingClientRect();
        const rMax = yMaxTick.getBoundingClientRect();
        
        const topY = (rMax.top + rMax.height / 2) - ezRect.top;
        const bottomY = (rMin.top + rMin.height / 2) - ezRect.top;
        
        yAxis.style.top = topY + 'px';
        yAxis.style.height = (bottomY - topY) + 'px';
    }

    const wBar = document.querySelector('.wavelength-bar');
    const molViewer = document.getElementById('molecule-3d-viewer');
    const beam = document.getElementById('energy-beam');
    const container = document.querySelector('.immersive-visualizer');

    if(!wBar || !molViewer || !beam || !container) return;

    const wRect = wBar.getBoundingClientRect();
    const mRect = molViewer.getBoundingClientRect();
    const cRect = container.getBoundingClientRect();

    beam.style.top = (wRect.bottom - cRect.top) + 'px';
    beam.style.left = (wRect.left - cRect.left) + 'px';
    beam.style.width = wRect.width + 'px';
    
    const heightCalc = (mRect.top + (mRect.height * 0.45) - wRect.bottom);
    beam.style.height = Math.max(0, heightCalc) + 'px'; 
}

async function selectMolecule(id, element) {
    document.querySelectorAll('.molecule-list li').forEach(li => li.classList.remove('active'));
    if (element) element.classList.add('active');

    const mol = moleculeData.find(m => m.id === id);
    if (!mol) return;

    currentMolMetadata = globalMetadata[id]; 

    const dashboard = document.querySelector('.dashboard');
    if (dashboard) {
        dashboard.classList.remove('initial-state');
        dashboard.classList.add('has-selection');
    }

    document.getElementById('empty-state').classList.add('hidden');
    document.getElementById('active-state').classList.remove('hidden');
    document.getElementById('global-visualizer-controls').classList.remove('hidden');
    
    document.getElementById('display-formula').textContent = mol.unicode;
    document.getElementById('display-csd').textContent = mol.id;
    
    lockedIndex = -1; 
    render3DMolecule(mol.molblock); 
    
    revealProgress = 0; 
    revealStartTimestamp = performance.now();
    
    try {
        const response = await fetch(`spectrums/${id}.bin`);
        if (!response.ok) throw new Error("Failed to load spectrum binary array.");
        const buffer = await response.arrayBuffer();
        
        const extract = (idx) => new Float32Array(buffer, idx * 5000 * 4, 5000);
        
        spectraData.gt.base = extract(0);
        spectraData.schnet.base = extract(1);
        spectraData.gat.base = extract(2);

        const getArrayMax = (arr) => {
            let max = 0;
            for(let i = 0; i < arr.length; i++) { if(arr[i] > max) max = arr[i]; }
            return max || 1.0;
        };

        Object.keys(spectraData).forEach(key => {
            spectraData[key].max = getArrayMax(spectraData[key].base);
        });

        overallMax = Math.max(spectraData.gt.max, spectraData.schnet.max, spectraData.gat.max);
        
        const topTick = document.getElementById('y-val-max');
        topTick.textContent = isPdfMode ? "1.00" : overallMax.toFixed(2);

        resizeCanvas();
        startSpectrumAnimation();
        
        const isPortrait = window.matchMedia("(max-width: 768px) and (orientation: portrait)").matches;
        if (isPortrait) {
            document.getElementById('active-state').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    } catch (err) {
        console.error(err);
    }
}

function render3DMolecule(molblock) {
    const viewerElement = document.getElementById('molecule-3d-viewer');
    viewerElement.innerHTML = ''; 
    if(!molblock) return;

    let viewer = $3Dmol.createViewer(viewerElement);
    viewer.setBackgroundColor(0x000000, 0);

    viewer.addModel(molblock, "sdf");
    
    const colorC = "#4b5563"; 
    const colorO = "#ff0055"; 
    const colorN = "#00f0ff"; 
    const colorH = "#64748b"; 
    const colorOther = "#ef4444";

    viewer.setStyle({elem: "C"}, {stick: {radius: 0.18, color: colorC}, sphere: {radius: 0.4, color: colorC}});
    viewer.setStyle({elem: "O"}, {stick: {radius: 0.18, color: colorO}, sphere: {radius: 0.4, color: colorO}});
    viewer.setStyle({elem: "N"}, {stick: {radius: 0.18, color: colorN}, sphere: {radius: 0.4, color: colorN}});
    viewer.setStyle({elem: "H"}, {stick: {radius: 0.1}, sphere: {radius: 0.25, color: colorH}});
    viewer.setStyle({not: {elem: ["C", "O", "N", "H"]}}, {stick: {radius: 0.18, color: colorOther}, sphere: {radius: 0.4, color: colorOther}});

    viewer.addSurface($3Dmol.SurfaceType.VDW, {
        opacity: 0.15,
        color: "#00f0ff" 
    });

    viewer.addPropertyLabels("elem", {
        not: { elem: ["C", "H"] }
    }, {
        font: "sans-serif",
        fontSize: 13,
        fontColor: "#ffffff",
        fontOpacity: 1,
        borderThickness: 1,
        borderColor: "#00f0ff", 
        backgroundColor: "rgb(10, 15, 30)",
        backgroundOpacity: 0.8,
        borderRadius: 4,
        alignment: "center"
    });
    
    viewer.zoomTo();
    viewer.zoom(1.5);
    viewer.spin("y", 0.5);
    viewer.render();

    setTimeout(syncLayout, 150); 
}

function resizeCanvas() {
    const canvas = document.getElementById('spectrum-canvas');
    if(!canvas) return;
    const container = canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = container.clientWidth * dpr;
    canvas.height = container.clientHeight * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
}

function hexToRgba(hex, alpha) {
    let r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function startSpectrumAnimation() {
    if (animationId) cancelAnimationFrame(animationId);
    
    const canvas = document.getElementById('spectrum-canvas');
    const ctx = canvas.getContext('2d');
    const points = 5000; 
    let time = 0;

    function draw(timestamp) {
        const width = canvas.width / (window.devicePixelRatio || 1);
        const height = canvas.height / (window.devicePixelRatio || 1);
        ctx.clearRect(0, 0, width, height);
        time += 0.015;

        let elapsed = timestamp - revealStartTimestamp;
        revealProgress = Math.min(elapsed / 1200, 1.0);
        
        let easeY = 1 - Math.pow(1 - revealProgress, 3); 
        let easeX = 1 - Math.pow(1 - revealProgress, 4); 

        const lerp = (start, end, amt) => (1 - amt) * start + amt * end;
        
        spectraData.gt.targetScale = isPdfMode ? (1.0 / spectraData.gt.max) : (1.0 / overallMax);
        spectraData.schnet.targetScale = isPdfMode ? (1.0 / spectraData.schnet.max) : (1.0 / overallMax);
        spectraData.gat.targetScale = isPdfMode ? (1.0 / spectraData.gat.max) : (1.0 / overallMax);

        ['gt', 'schnet', 'gat'].forEach(key => {
            spectraData[key].currentScale = lerp(spectraData[key].currentScale, spectraData[key].targetScale, 0.11);
        });

        const graphHeight = height - 20;

        const getValAtX = (x, data) => {
            const nm = 100 + (x / width) * 800;
            if (nm < 10) return 0; 
            const eV = 1239.84198 / nm;
            
            const x_min = currentMolMetadata?.x_min !== undefined ? currentMolMetadata.x_min : 1.0;
            const x_max = currentMolMetadata?.x_max !== undefined ? currentMolMetadata.x_max : 10.0;
            
            const exactIdx = ((eV - x_min) / (x_max - x_min)) * (points - 1);
            
            if (exactIdx >= 0 && exactIdx < points - 1) {
                const idxFloor = Math.floor(exactIdx);
                const idxCeil = Math.ceil(exactIdx);
                const remainder = exactIdx - idxFloor;
                return (1 - remainder) * data[idxFloor] + remainder * data[idxCeil];
            }
            return 0; 
        };

        hoveredIndex = -1;
        let closestDist = Infinity;
        const keys = ['gat', 'schnet', 'gt'];

        if (mouseX > 0 && mouseY > 0) {
            keys.forEach(key => {
                const data = spectraData[key].base;
                if (!data) return;
                const scale = spectraData[key].currentScale;
                
                const val = getValAtX(mouseX, data);
                const targetY = height - (val * scale * graphHeight);
                const dist = Math.abs(mouseY - targetY);
                
                if (dist < 40 && dist < closestDist) {
                    closestDist = dist;
                    hoveredIndex = key;
                }
            });
        }

        const activeFocus = lockedIndex !== -1 ? lockedIndex : hoveredIndex;

        const drawLine = (key, wobbleSpeed, wobbleAmp, isGT) => {
            const data = spectraData[key].base;
            if (!data) return;
            const scale = spectraData[key].currentScale;
            const baseColor = spectraData[key].color;
            
            let lineOpacity = revealProgress;
            if (activeFocus !== -1 && activeFocus !== key) lineOpacity *= 0.3; 
            if (activeFocus === key) lineOpacity = 1.0; 

            let lineGradient = ctx.createLinearGradient(0, 0, width, 0);
            lineGradient.addColorStop(0, hexToRgba(baseColor, 0)); 
            lineGradient.addColorStop(0.05, hexToRgba(baseColor, lineOpacity)); 
            lineGradient.addColorStop(0.95, hexToRgba(baseColor, lineOpacity)); 
            lineGradient.addColorStop(1, hexToRgba(baseColor, 0));

            let glowGradient = ctx.createLinearGradient(0, 0, width, 0);
            glowGradient.addColorStop(0, hexToRgba('#8a2be2', 0));
            glowGradient.addColorStop(0.05, hexToRgba('#8a2be2', lineOpacity * 0.5)); 
            glowGradient.addColorStop(0.375, hexToRgba('#4a00e0', lineOpacity * 0.5)); 
            glowGradient.addColorStop(0.56, hexToRgba('#00ff00', lineOpacity * 0.5));  
            glowGradient.addColorStop(0.75, hexToRgba('#ff0000', lineOpacity * 0.5));  
            glowGradient.addColorStop(0.95, hexToRgba('#660000', lineOpacity * 0.5)); 
            glowGradient.addColorStop(1, hexToRgba('#660000', 0));

            const buildPath = () => {
                ctx.beginPath();
                let firstPoint = true;
                for (let x = 0; x <= width * easeX; x += 2) {
                    const val = getValAtX(x, data);
                    const wobble = Math.sin((x/50) * 0.05 + time * wobbleSpeed) * wobbleAmp * easeY;
                    const targetY = height - (val * scale * graphHeight);
                    const y = height - ((height - targetY) * easeY) + wobble; 
                    
                    if (firstPoint) {
                        ctx.moveTo(x, y);
                        firstPoint = false;
                    } else {
                        ctx.lineTo(x, y);
                    }
                }
            };

            buildPath();
            ctx.save();
            ctx.strokeStyle = glowGradient;
            ctx.lineWidth = 16;
            ctx.filter = 'blur(13px)';
            ctx.stroke();
            ctx.restore();

            buildPath();
            ctx.save();
            ctx.strokeStyle = lineGradient;
            ctx.lineWidth = isGT ? 5.5 : 5.5; 
            if (isGT) {
                ctx.setLineDash([12, 10]);
                ctx.lineCap = 'round';
            }
            ctx.stroke();
            ctx.restore();

            const legItem = document.getElementById(`leg-${key}`);
            if (legItem) {
                legItem.style.opacity = (activeFocus === -1 || activeFocus === key) ? '1' : '0.4';
                legItem.style.fontWeight = (activeFocus === key) ? '700' : '400';
            }
        };

        drawLine('gat', 1.5, 3, false);
        drawLine('schnet', 1.2, 2, false);
        drawLine('gt', 0.8, 1, true); 

        const tooltip = document.getElementById('spectrum-tooltip');
        if (activeFocus !== -1 && mouseX > 0 && mouseY > 0 && currentMolMetadata) {
            const data = spectraData[activeFocus].base;
            const scale = spectraData[activeFocus].currentScale;
            const modelColor = spectraData[activeFocus].color;
            
            const nm = 100 + (mouseX / width) * 800;
            const val = getValAtX(mouseX, data);
            const targetY = height - (val * scale * graphHeight);
            
            const roundedNm = Math.round(nm);
            
            let rangeLabel = "UV";
            if (roundedNm >= 400 && roundedNm <= 700) rangeLabel = "VIS";
            else if (roundedNm > 700) rangeLabel = "NIR";
            
            ctx.beginPath();
            ctx.moveTo(mouseX, targetY);
            ctx.lineTo(mouseX, height);
            ctx.strokeStyle = hexToRgba(modelColor, 0.8);
            ctx.lineWidth = 1.5;
            ctx.setLineDash([]); 
            ctx.stroke();
            
            ctx.beginPath();
            ctx.moveTo(0, targetY);
            ctx.lineTo(mouseX, targetY);
            ctx.strokeStyle = hexToRgba(modelColor, 0.8);
            ctx.lineWidth = 1.5; 
            ctx.setLineDash([]); 
            ctx.stroke();

            const modelNames = { gt: "Ground Truth", schnet: "SchNet", gat: "GAT" };
            const isGT = activeFocus === 'gt';
            
            let jsdVal = "-";
            if (!isGT && currentMolMetadata.jsd) {
                const keys = Object.keys(currentMolMetadata.jsd);
                const match = keys.find(k => k.toLowerCase() === activeFocus.toLowerCase());
                if (match) jsdVal = currentMolMetadata.jsd[match].toFixed(4);
            }
            
            const topVal = parseFloat(document.getElementById('y-val-max').textContent);
            const displayVal = (val * scale * topVal).toFixed(3);
            
            tooltip.innerHTML = `
                <div class="tt-header" style="color: ${modelColor}; border-color: ${hexToRgba(modelColor, 0.3)}">
                    <span class="tt-dot" style="background:${modelColor}; box-shadow: 0 0 5px ${modelColor}"></span> 
                    ${modelNames[activeFocus]}
                </div>
                <div class="tt-row"><span class="tt-lbl">${isPdfMode ? 'Density' : 'Intensity'}:</span> <b>${displayVal}</b></div>
                <div class="tt-row"><span class="tt-lbl">&lambda;:</span> <b>${roundedNm} nm (${rangeLabel})</b></div>
                <div class="tt-row"><span class="tt-lbl">JSD:</span> <b>${jsdVal}</b></div>
            `;
            
            tooltip.classList.remove('hidden');
            
            const ttRect = tooltip.getBoundingClientRect();

            if (!isTouch) {
                let offsetX = 15;
                let offsetY = -15;
                
                if (mouseX + 15 + ttRect.width > width) offsetX = -ttRect.width - 15;
                if (mouseY - 15 + ttRect.height > height) offsetY = -ttRect.height - 15;
                
                tooltip.style.left = mouseX + 'px';
                tooltip.style.top = mouseY + 'px';
                tooltip.style.transform = `translate(${offsetX}px, ${offsetY}px)`;
            } else {
                if (window.matchMedia("(orientation: portrait)").matches) {
                    const padding = 10;
                    
                    let idealLeft = mouseX - (ttRect.width / 2);
                    
                    let maxLeft = width - ttRect.width - padding;
                    
                    
                    let safeLeft = Math.max(padding, Math.min(idealLeft, maxLeft));
                    
                    tooltip.style.left = safeLeft + 'px';
                    tooltip.style.top = mouseY + 'px';
                    
                    tooltip.style.transform = 'translate(0px, -110%)';
                } else {
                    
                    tooltip.style.left = mouseX + 'px';
                    tooltip.style.top = (mouseY - 60) + 'px';
                    tooltip.style.transform = 'translate(-50%, -100%)';
                }
            }
        } else {
            tooltip.classList.add('hidden');
        }

        animationId = requestAnimationFrame(draw);
    }
    
    requestAnimationFrame(draw);
}