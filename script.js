let moleculeData = [];
let globalMetadata = {};
let currentMolMetadata = null; 
let animationId = null;
let revealProgress = 0;
let revealStartTimestamp = 0;
let isTouch = false; 
let globalViewer = null;
let activeMoleculeId = null;

let currentFilteredData = []; 
let currentRenderedCount = 0;
const ITEMS_PER_PAGE = 20;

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

    const listElement = document.getElementById('molecule-list');
    listElement.addEventListener('scroll', function() {
        
        if (this.scrollTop + this.clientHeight >= this.scrollHeight - 100) {
            loadMoreItems();
        }
    });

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
        
        currentFilteredData = [...moleculeData];
        loadMoreItems();
        setupSearch();
    } catch (error) {
        console.error("Error loading metadata:", error);
    }

    let resizeTimeout;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimeout);
        resizeTimeout = setTimeout(() => {
            resizeCanvas();
            syncLayout();
        }, 50);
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
    

    
    if (window.matchMedia("(max-width: 850px)").matches) {
        let tooltipTimeout = null;
        let holdActive = false;

        const clearAllTooltips = () => {
            document.querySelectorAll('.ui-tooltip.mobile-visible').forEach(t => t.classList.remove('mobile-visible'));
        };

        document.querySelectorAll('.ui-tooltip').forEach(el => {
            let startX = 0, startY = 0;

            
            el.addEventListener('touchstart', (e) => {
                const touch = e.touches[0];
                startX = touch.clientX; 
                startY = touch.clientY;
                holdActive = false;

                
                const isHoldTarget = e.target.closest('.action-icon') || e.target.closest('.pulse-icon') || e.target.closest('.switch') || el.classList.contains('action-icon');

                clearAllTooltips();

                if (isHoldTarget) {
                    
                    tooltipTimeout = setTimeout(() => {
                        holdActive = true;
                        el.classList.add('mobile-visible');
                    }, 400); 
                }
            }, { passive: true });

            
            el.addEventListener('touchmove', (e) => {
                if (!tooltipTimeout) return;
                const touch = e.touches[0];
                if (Math.abs(touch.clientX - startX) > 15 || Math.abs(touch.clientY - startY) > 15) {
                    clearTimeout(tooltipTimeout);
                    holdActive = false;
                }
            }, { passive: true });

            
            el.addEventListener('touchend', (e) => {
                clearTimeout(tooltipTimeout);

                const isHoldTarget = e.target.closest('.action-icon') || e.target.closest('.pulse-icon') || e.target.closest('.switch') || el.classList.contains('action-icon');

                if (isHoldTarget) {
                    if (holdActive) {
                        
                        setTimeout(() => el.classList.remove('mobile-visible'), 1500);
                    }
                } else {
                    
                    
                    if (Math.abs(e.changedTouches[0].clientX - startX) < 15 && Math.abs(e.changedTouches[0].clientY - startY) < 15) {
                        el.classList.add('mobile-visible');
                        setTimeout(() => el.classList.remove('mobile-visible'), 2000);
                    }
                }
            });

            
            
            el.addEventListener('click', (e) => {
                if (holdActive) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.stopImmediatePropagation();
                }
            }, true); 
        });

        
        document.addEventListener('touchstart', (e) => {
            if (!e.target.closest('.ui-tooltip')) {
                clearAllTooltips();
            }
        }, { passive: true });
    }
});


function selectRandomMolecule() {
    if (!moleculeData || moleculeData.length === 0) return;
    
    
    const randomIndex = Math.floor(Math.random() * moleculeData.length);
    const randomMol = moleculeData[randomIndex];
    
    
    selectMolecule(randomMol.id, null);

    
    
    const searchBox = document.getElementById('search-box');
    if (searchBox) {
        searchBox.value = randomMol.id; 
        
        
        searchBox.dispatchEvent(new Event('input')); 
        
        
        setTimeout(() => {
            const renderedItem = document.getElementById(`mol-${randomMol.id}`);
            if (renderedItem) {
                document.querySelectorAll('.molecule-list li').forEach(li => li.classList.remove('active'));
                renderedItem.classList.add('active');
            }
        }, 50); 
    }
}

function toggleInfoModal() {
    const modal = document.getElementById('info-modal');
    const overlay = document.getElementById('info-overlay');
    
    modal.classList.toggle('hidden');
    overlay.classList.toggle('hidden');

    
    if (!modal.classList.contains('hidden')) {
        
        modal.scrollTop = 0; 
        
        
        const modalContent = modal.querySelector('.info-modal-content');
        if (modalContent) {
            modalContent.scrollTop = 0;
        }
    }
}


function toggleLock(key) {
    lockedIndex = (lockedIndex === key) ? -1 : key;
    hoveredIndex = key; 
}

function setupSearch() {
    const searchBox = document.getElementById('search-box');
    const clearBtn = document.getElementById('clear-search');
    
    const performSearch = (query) => {
        currentFilteredData = moleculeData.filter(m => 
            m.ascii.toLowerCase().includes(query) || 
            m.unicode.toLowerCase().includes(query) || 
            m.id.toLowerCase().includes(query)
        );
        
        currentRenderedCount = 0;
        const listElement = document.getElementById('molecule-list');
        listElement.innerHTML = ''; 
        
        if (currentFilteredData.length === 0) {
            
            listElement.innerHTML = '<li style="justify-content: center; color: var(--text-muted); cursor: default; hover: none;">No molecules found.</li>';
        } else {
            loadMoreItems();
        }
    };

    searchBox.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        
        
        if (query.length > 0) {
            clearBtn.classList.remove('hidden');
        } else {
            clearBtn.classList.add('hidden');
        }
        
        performSearch(query);
    });

    
    clearBtn.addEventListener('click', () => {
        searchBox.value = '';
        clearBtn.classList.add('hidden');
        performSearch('');
        
    });
}

function loadMoreItems() {
    const listElement = document.getElementById('molecule-list');
    
    
    const nextBatch = currentFilteredData.slice(currentRenderedCount, currentRenderedCount + ITEMS_PER_PAGE);
    if (nextBatch.length === 0) return; 

    const html = nextBatch.map(m => `
        <li onclick="selectMolecule('${m.id}', this)" id="mol-${m.id}">
            <div class="mol-info">
                <span class="formula">${m.unicode}</span>
                <span class="csd">(${m.id})</span>
            </div>
            <img src="molecules/${m.id}.svg" class="mol-thumb" alt="${m.unicode}" loading="lazy" onerror="this.style.display='none'"/>
        </li>
    `).join('');

    listElement.insertAdjacentHTML('beforeend', html);
    currentRenderedCount += nextBatch.length;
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

        yAxis.style.opacity = '1';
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
    
    
    if (animationId) {
        cancelAnimationFrame(animationId);
        animationId = null;
    }

    
    const canvas = document.getElementById('spectrum-canvas');
    if (canvas) {
        const ctx = canvas.getContext('2d');
        
        ctx.clearRect(0, 0, canvas.width * 2, canvas.height * 2);
    }

    
    activeMoleculeId = id; 
    const currentFetchId = id; 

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
    hoveredIndex = -1;
    mouseX = -1;
    mouseY = -1;
    isTouch = false;
    const tooltip = document.getElementById('spectrum-tooltip');
    if (tooltip) tooltip.classList.add('hidden');

    
    
    const spectrumFetchPromise = fetch(`spectrums/${id}.bin`);

    
    
    render3DMolecule(mol.molblock); 
    
    try {
        
        
        const response = await spectrumFetchPromise;
        if (!response.ok) throw new Error("Failed to load spectrum binary array.");
        const buffer = await response.arrayBuffer();

        
        if (activeMoleculeId !== currentFetchId) return; 
        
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
        
        Object.keys(spectraData).forEach(key => {
            spectraData[key].currentScale = isPdfMode 
                ? (1.0 / spectraData[key].max) 
                : (1.0 / overallMax);
        });

        const topTick = document.getElementById('y-val-max');
        topTick.textContent = isPdfMode ? "1.00" : overallMax.toFixed(2);

        resizeCanvas();

        
        
        revealProgress = 0; 
        revealStartTimestamp = null; 
        
                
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
    if(!molblock) return;

    
    if (!globalViewer) {
        globalViewer = $3Dmol.createViewer(viewerElement);
        globalViewer.setBackgroundColor(0x000000, 0);
    } else {
        globalViewer.clear();
    }

    globalViewer.addModel(molblock, "sdf");
    
    const colorC = "#4b5563"; 
    const colorO = "#ff0055"; 
    const colorN = "#00f0ff"; 
    const colorH = "#64748b"; 
    const colorOther = "#ef4444";

    
    globalViewer.setStyle({elem: "C"}, {stick: {radius: 0.18, color: colorC}, sphere: {radius: 0.4, color: colorC}});
    globalViewer.setStyle({elem: "O"}, {stick: {radius: 0.18, color: colorO}, sphere: {radius: 0.4, color: colorO}});
    globalViewer.setStyle({elem: "N"}, {stick: {radius: 0.18, color: colorN}, sphere: {radius: 0.4, color: colorN}});
    globalViewer.setStyle({elem: "H"}, {stick: {radius: 0.1}, sphere: {radius: 0.25, color: colorH}});
    globalViewer.setStyle({not: {elem: ["C", "O", "N", "H"]}}, {stick: {radius: 0.18, color: colorOther}, sphere: {radius: 0.4, color: colorOther}});

    const isMobile = window.matchMedia("(max-width: 768px)").matches;

    globalViewer.addPropertyLabels("elem", {
        not: { elem: ["C", "H"] }
    }, {
        font: "sans-serif",
        fontSize: isMobile ? 8 : 13, 
        fontColor: "#ffffff",
        fontOpacity: 1,
        borderThickness: 1,
        borderColor: "#00f0ff", 
        backgroundColor: "rgb(10, 15, 30)",
        backgroundOpacity: 0.8,
        borderRadius: 4,
        alignment: "center"
    });

    globalViewer.zoomTo();
    globalViewer.zoom(1.5);
    globalViewer.spin("y", 0.5);
    globalViewer.render();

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
    if (animationId) {
        cancelAnimationFrame(animationId);
        animationId = null;
    }
    
    
    const isMobile = window.matchMedia("(max-width: 768px)").matches || 
                     window.matchMedia("(max-width: 850px) and (orientation: landscape)").matches;

    const wobbleConfig = {
        throttleFrames: 2,   
        pixelStep: 1,        
        timeSpeed: 0.00075,  
        waveLength: 0.05,    
        amplitude: 1.5,      
        threshold: 0.005,     
        fadeRange: 0.02      
    };

    if (!isMobile) {
        wobbleConfig.amplitude *= 2
    }
    
    let frameCounter = 0;
    let cachedTime = 0;

    const canvas = document.getElementById('spectrum-canvas');
    const ctx = canvas.getContext('2d');
    const points = 5000; 
    let time = 0;
    let lastTimestamp = null;

    function draw(timestamp) {
        
        frameCounter++; 

        if (!revealStartTimestamp) revealStartTimestamp = timestamp;

        const width = canvas.width / (window.devicePixelRatio || 1);
        const height = canvas.height / (window.devicePixelRatio || 1);
        ctx.clearRect(0, 0, width, height);
        time += 0.015;

        let elapsed = timestamp - revealStartTimestamp;
        revealProgress = Math.min(elapsed / 1200, 1.0);

        let easeY = 1 - Math.pow(1 - revealProgress, 3); 
        let easeX = 1 - Math.pow(1 - revealProgress, 4); 

        if (!lastTimestamp) lastTimestamp = timestamp;
        
        let dt = timestamp - lastTimestamp;
        lastTimestamp = timestamp;

        
        if (dt > 100) dt = 16.6;

        spectraData.gt.targetScale = isPdfMode ? (1.0 / spectraData.gt.max) : (1.0 / overallMax);
        spectraData.schnet.targetScale = isPdfMode ? (1.0 / spectraData.schnet.max) : (1.0 / overallMax);
        spectraData.gat.targetScale = isPdfMode ? (1.0 / spectraData.gat.max) : (1.0 / overallMax);

        const speedFactor = 0.075; 
        const interpolationValue = 1 - Math.exp(-speedFactor * (dt / 16.66));

        ['gt', 'schnet', 'gat'].forEach(key => {
            spectraData[key].currentScale = spectraData[key].currentScale + 
                (spectraData[key].targetScale - spectraData[key].currentScale) * interpolationValue;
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

        const getWobbleOffset = (val, currentX) => {
            if (val <= wobbleConfig.threshold) return 0;
            
            const intensity = Math.min(1, (val - wobbleConfig.threshold) / wobbleConfig.fadeRange);
            return Math.sin(cachedTime + (currentX * wobbleConfig.waveLength)) * (wobbleConfig.amplitude * intensity);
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
                let actualY = height - ((height - targetY) * easeY);
                
                
                if (val > wobbleConfig.threshold) {
                    actualY += getWobbleOffset(val, mouseX);
                }

                const dist = Math.abs(mouseY - actualY);
                if (dist < 40 && dist < closestDist) {
                    closestDist = dist;
                    hoveredIndex = key;
                }
            });
        }

        const activeFocus = lockedIndex !== -1 ? lockedIndex : hoveredIndex;

        const drawLine = (key, isGT) => {
            const data = spectraData[key].base;
            if (!data) return;
            const scale = spectraData[key].currentScale;
            const baseColor = spectraData[key].color;
            
            let lineOpacity = revealProgress;
            if (activeFocus !== -1 && activeFocus !== key) lineOpacity *= 0.3; 
            if (activeFocus === key) lineOpacity = 1.0; 


            const glowOpacityModifier = isMobile ? 0.4 : 0.5; 

            let lineGradient = ctx.createLinearGradient(0, 0, width, 0);
            lineGradient.addColorStop(0, hexToRgba(baseColor, 0)); 
            lineGradient.addColorStop(0.05, hexToRgba(baseColor, lineOpacity)); 
            lineGradient.addColorStop(0.95, hexToRgba(baseColor, lineOpacity)); 
            lineGradient.addColorStop(1, hexToRgba(baseColor, 0));

            let glowGradient = ctx.createLinearGradient(0, 0, width, 0);
            glowGradient.addColorStop(0, hexToRgba('#8a2be2', 0));
            glowGradient.addColorStop(0.05, hexToRgba('#8a2be2', lineOpacity * glowOpacityModifier)); 
            glowGradient.addColorStop(0.375, hexToRgba('#4a00e0', lineOpacity * glowOpacityModifier)); 
            glowGradient.addColorStop(0.56, hexToRgba('#00ff00', lineOpacity * glowOpacityModifier));  
            glowGradient.addColorStop(0.75, hexToRgba('#ff0000', lineOpacity * glowOpacityModifier));  
            glowGradient.addColorStop(0.95, hexToRgba('#660000', lineOpacity * glowOpacityModifier)); 
            glowGradient.addColorStop(1, hexToRgba('#660000', 0));

            const buildPath = () => {
                ctx.beginPath();
                let firstPoint = true;
                
                
                if (frameCounter % wobbleConfig.throttleFrames === 0) {
                    cachedTime = Date.now() * wobbleConfig.timeSpeed; 
                }
                
                const endX = width * easeX;

                
                for (let x = 0; x <= endX; x += wobbleConfig.pixelStep) {
                    const val = getValAtX(x, data);
                    const targetY = height - (val * scale * graphHeight);
                    let y = height - ((height - targetY) * easeY); 
                    
                    if (val > wobbleConfig.threshold) {
                        y += getWobbleOffset(val, x);
                    }

                    if (firstPoint) {
                        ctx.moveTo(x, y);
                        firstPoint = false;
                    } else {
                        ctx.lineTo(x, y);
                    }
                }
                
                
                if (endX % wobbleConfig.pixelStep !== 0) {
                    const finalVal = getValAtX(endX, data);
                    const finalTargetY = height - (finalVal * scale * graphHeight);
                    let finalY = height - ((height - finalTargetY) * easeY);
                    if (finalVal > wobbleConfig.threshold) {
                        finalY += getWobbleOffset(finalVal, endX);
                    }
                    ctx.lineTo(endX, finalY);
                }
            };

            buildPath();
            ctx.save();
            ctx.strokeStyle = glowGradient;
            
            if (isMobile) {
                ctx.lineWidth = 8;
                ctx.globalAlpha = 0.3;
                ctx.lineJoin = 'round';
                ctx.stroke();
            } else {
                ctx.lineWidth = 24; 
                ctx.globalAlpha = 0.3;
                ctx.lineJoin = 'round';
                ctx.stroke();
            }
            ctx.restore();

            buildPath();
            ctx.save();
            ctx.strokeStyle = lineGradient;
            ctx.lineWidth = isMobile ? 2.2 : 5.5; 
            
            if (isGT) {
                ctx.setLineDash([12, 10]);
                ctx.lineCap = 'round';
            }
            ctx.lineJoin = 'round';
            ctx.stroke();
            ctx.restore();
            
            const legItem = document.getElementById(`leg-${key}`);
            if (legItem) {
                legItem.style.opacity = (activeFocus === -1 || activeFocus === key) ? '1' : '0.4';
                legItem.style.fontWeight = (activeFocus === key) ? '700' : '400';
            }
        };
        
        drawLine('gat', false);
        drawLine('schnet', false);
        drawLine('gt', true); 

        const tooltip = document.getElementById('spectrum-tooltip');
        if (activeFocus !== -1 && mouseX > 0 && mouseY > 0 && currentMolMetadata) {
            const data = spectraData[activeFocus].base;
            const scale = spectraData[activeFocus].currentScale;
            const modelColor = spectraData[activeFocus].color;
            
            const nm = 100 + (mouseX / width) * 800;
            const val = getValAtX(mouseX, data);
            
            
            const targetY = height - (val * scale * graphHeight);
            let actualY = height - ((height - targetY) * easeY);
            
            if (val > wobbleConfig.threshold) {
                actualY += getWobbleOffset(val, mouseX);
            }
            
            const roundedNm = Math.round(nm);
            
            let rangeLabel = "UV";
            if (roundedNm >= 400 && roundedNm <= 700) rangeLabel = "VIS";
            else if (roundedNm > 700) rangeLabel = "NIR";
            
            ctx.beginPath();
            ctx.moveTo(mouseX, actualY);
            ctx.lineTo(mouseX, height);
            ctx.strokeStyle = hexToRgba(modelColor, 0.8);
            ctx.lineWidth = 1.5;
            ctx.setLineDash([]); 
            ctx.lineJoin = 'round';
            ctx.stroke();
            
            ctx.beginPath();
            ctx.moveTo(0, actualY);
            ctx.lineTo(mouseX, actualY);
            ctx.strokeStyle = hexToRgba(modelColor, 0.8);
            ctx.lineWidth = 1.5; 
            ctx.setLineDash([]); 
            ctx.lineJoin = 'round';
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
                
                const padding = 10;
                
                
                let idealLeft = mouseX - (ttRect.width / 2);
                
                
                let maxLeft = width - ttRect.width - padding;
                
                
                let safeLeft = Math.max(padding, Math.min(idealLeft, maxLeft));
                
                
                let safeTop = mouseY - ttRect.height - 25; 
                
                
                if (safeTop < padding) {
                    safeTop = mouseY + 25;
                }
                
                
                tooltip.style.left = safeLeft + 'px';
                tooltip.style.top = safeTop + 'px';
                tooltip.style.transform = 'none';
            }
        } else {
            tooltip.classList.add('hidden');
        }

        animationId = requestAnimationFrame(draw);
    }
    
    
    animationId = requestAnimationFrame(draw);    
}