import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const TILE_SIZE = 2; // Initial, will be updated
const MAP_SIZE = 24;
const ASSETS_PATH = 'map/';
const CHAR_PATH = '캐/';

// --- Scene Setup ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb); // Sky blue
scene.fog = new THREE.Fog(0x87ceeb, 10, 45);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 1000);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

// --- Lights ---
const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
scene.add(ambientLight);

const sunLight = new THREE.DirectionalLight(0xffffff, 1);
sunLight.position.set(50, 100, 50);
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = 2048;
sunLight.shadow.mapSize.height = 2048;
scene.add(sunLight);

// --- Asset Loading ---
const loader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();
const models = {};
const animals = [
    'beaver', 'bee', 'bunny', 'cat', 'caterpillar', 'chick', 'cow', 'crab', 'deer', 'dog', 
    'elephant', 'fish', 'fox', 'giraffe', 'hog', 'koala', 'lion', 'monkey', 'panda', 
    'parrot', 'penguin', 'pig', 'polar', 'tiger'
];

const assetsToLoad = [
    { name: 'floor', path: ASSETS_PATH + 'floor.glb' },
    { name: 'wall', path: ASSETS_PATH + 'wall.glb' },
    { name: 'barrel', path: ASSETS_PATH + 'barrel.glb' },
    { name: 'chest', path: ASSETS_PATH + 'chest.glb' }
];

// Add animals to loading list
animals.forEach(animal => {
    assetsToLoad.push({ name: `animal_${animal}`, path: CHAR_PATH + `animal-${animal}.glb` });
});

let loadedCount = 0;
const loadingBar = document.getElementById('progress');
const loadingScreen = document.getElementById('loading-screen');
const gameUI = document.getElementById('game-ui');

// Load colormaps
const mapTexture = texLoader.load(ASSETS_PATH + 'Textures/colormap.png', (tex) => {
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
});
const charTexture = texLoader.load(CHAR_PATH + 'Textures/colormap.png', (tex) => {
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
});

function loadAssets() {
    console.log("Starting to load", assetsToLoad.length, "assets...");
    assetsToLoad.forEach(asset => {
        loader.load(asset.path, (gltf) => {
            models[asset.name] = gltf.scene;
            
            const isAnimal = asset.name.startsWith('animal_');
            const tex = isAnimal ? charTexture : mapTexture;

            gltf.scene.traverse(node => {
                if (node.isMesh) {
                    node.castShadow = true;
                    node.receiveShadow = true;
                    if (node.material && tex) {
                        node.material.map = tex;
                        node.material.needsUpdate = true;
                    }
                }
            });

            loadedCount++;
            loadingBar.style.width = (loadedCount / assetsToLoad.length) * 100 + '%';
            if (loadedCount === assetsToLoad.length) initGame();
        }, undefined, (error) => {
            console.error(`Failed to load ${asset.name} at ${asset.path}:`, error);
            loadedCount++; 
            if (loadedCount === assetsToLoad.length) initGame();
        });
    });
}

// --- Game Logic ---
let player;
let playerModel;
let selectedAnimal = null;
let userNickname = "";
const bots = [];
const collidables = [];
const moveState = { forward: false, backward: false, left: false, right: false };

// Preview Scene Variables
let previewScene, previewCamera, previewRenderer, previewModel;

// --- Audio ---
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

function playClickSound(type = 'click') {
    const oscillator = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    if (type === 'click') {
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(800, audioCtx.currentTime);
        oscillator.frequency.exponentialRampToValueAtTime(400, audioCtx.currentTime + 0.1);
        gainNode.gain.setValueAtTime(0.1, audioCtx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.1);
        oscillator.start();
        oscillator.stop(audioCtx.currentTime + 0.1);
    } else if (type === 'start') {
        oscillator.type = 'triangle';
        oscillator.frequency.setValueAtTime(400, audioCtx.currentTime);
        oscillator.frequency.exponentialRampToValueAtTime(800, audioCtx.currentTime + 0.2);
        gainNode.gain.setValueAtTime(0.1, audioCtx.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.2);
        oscillator.start();
        oscillator.stop(audioCtx.currentTime + 0.2);
    }
}

function initGame() {
    console.log("Loading complete. Showing selection screen.");
    loadingScreen.classList.add('hidden');
    document.getElementById('selection-screen').classList.remove('hidden');

    initPreview();

    const grid = document.getElementById('animal-grid');
    const startBtn = document.getElementById('start-btn');
    const nicknameInput = document.getElementById('nickname');

    // Populate animal grid
    animals.forEach(animal => {
        const item = document.createElement('div');
        item.className = 'animal-item';
        item.innerText = animal;
        item.onclick = () => {
            playClickSound('click');
            document.querySelectorAll('.animal-item').forEach(el => el.classList.remove('selected'));
            item.classList.add('selected');
            selectedAnimal = animal;
            updatePreview(animal);
            checkReady();
        };
        grid.appendChild(item);
    });

    const checkReady = () => {
        startBtn.disabled = !(selectedAnimal && nicknameInput.value.trim().length > 0);
    };

    nicknameInput.oninput = checkReady;

    startBtn.onclick = () => {
        playClickSound('start');
        userNickname = nicknameInput.value.trim();
        document.getElementById('display-name').innerText = userNickname;
        document.getElementById('selection-screen').classList.add('hidden');
        gameUI.classList.remove('hidden');
        
        // Clean up preview
        if (previewRenderer) {
            previewRenderer.dispose();
            document.getElementById('preview-canvas-container').innerHTML = '';
        }
        
        runGame();
    };
}

function initPreview() {
    const container = document.getElementById('preview-canvas-container');
    previewScene = new THREE.Scene();
    previewCamera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    previewCamera.position.set(0, 1, 3);
    previewCamera.lookAt(0, 0.5, 0);

    previewRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    previewRenderer.setSize(250, 250);
    container.appendChild(previewRenderer.domElement);

    const light = new THREE.AmbientLight(0xffffff, 1);
    previewScene.add(light);
    const dirLight = new THREE.DirectionalLight(0xffffff, 1);
    dirLight.position.set(5, 5, 5);
    previewScene.add(dirLight);

    function animatePreview() {
        if (!previewRenderer) return;
        requestAnimationFrame(animatePreview);
        if (previewModel) previewModel.rotation.y += 0.02;
        previewRenderer.render(previewScene, previewCamera);
    }
    animatePreview();
}

function updatePreview(animal) {
    if (previewModel) previewScene.remove(previewModel);
    
    const modelKey = `animal_${animal}`;
    if (models[modelKey]) {
        previewModel = models[modelKey].clone();
        
        // Center and scale for preview
        const box = new THREE.Box3().setFromObject(previewModel);
        const size = box.getSize(new THREE.Vector3());
        const scale = 1.2 / (size.y || 1);
        previewModel.scale.set(scale, scale, scale);
        previewModel.position.y = 0;
        
        previewScene.add(previewModel);
    }
}

function runGame() {
    console.log("Starting game with", selectedAnimal, "as", userNickname);
    try {
        if (!models.floor || !models.barrel) {
            throw new Error("Critical map models (floor/barrel) missing!");
        }

        const floorBox = new THREE.Box3().setFromObject(models.floor);
        const floorSize = floorBox.getSize(new THREE.Vector3());
        const ACTUAL_TILE_SIZE = floorSize.x || 2;
        
        const boxBox = new THREE.Box3().setFromObject(models.barrel);
        const boxSize = boxBox.getSize(new THREE.Vector3());

        createMap(ACTUAL_TILE_SIZE);
        setupPlayer(ACTUAL_TILE_SIZE, boxSize.y);
        setupBots(ACTUAL_TILE_SIZE, boxSize.y);
        animate();
    } catch (e) {
        console.error("Game run failed:", e);
        alert("게임 실행 중 오류가 발생했습니다: " + e.message);
    }
}

function createMap(tileSize) {
    for (let x = 0; x < MAP_SIZE; x++) {
        for (let z = 0; z < MAP_SIZE; z++) {
            if (!models.floor) continue;
            const floorTile = models.floor.clone();
            floorTile.position.set(x * tileSize, 0, z * tileSize);
            scene.add(floorTile);

            if (x === 0 || x === MAP_SIZE - 1 || z === 0 || z === MAP_SIZE - 1) {
                if (!models.wall) continue;
                const wall = models.wall.clone();
                wall.position.set(x * tileSize, 0, z * tileSize);
                if (z === 0) wall.rotation.y = 0;
                else if (z === MAP_SIZE - 1) wall.rotation.y = Math.PI;
                else if (x === 0) wall.rotation.y = -Math.PI / 2;
                else if (x === MAP_SIZE - 1) wall.rotation.y = Math.PI / 2;
                scene.add(wall);
                collidables.push(new THREE.Box3().setFromObject(wall));
            } else if (Math.random() < 0.05) {
                const obstacleType = Math.random() > 0.5 ? 'barrel' : 'chest';
                if (!models[obstacleType]) continue;
                const obstacle = models[obstacleType].clone();
                obstacle.position.set(x * tileSize, 0, z * tileSize);
                obstacle.rotation.y = Math.random() * Math.PI * 2;
                scene.add(obstacle);
                collidables.push(new THREE.Box3().setFromObject(obstacle));
            }
        }
    }
}

function setupPlayer(tileSize, boxHeight) {
    const modelKey = `animal_${selectedAnimal}`;
    if (!models[modelKey]) {
        console.warn("Selected model missing, using cube instead.");
        playerModel = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({color: 0xffff00}));
    } else {
        playerModel = models[modelKey].clone();
    }
    
    const beeBox = new THREE.Box3().setFromObject(playerModel);
    const beeSize = beeBox.getSize(new THREE.Vector3());
    const beeScale = (boxHeight * 1.2) / (beeSize.y || 1);
    playerModel.scale.set(beeScale, beeScale, beeScale);

    const startY = selectedAnimal === 'bee' ? 0.4 : 0;
    playerModel.position.set(tileSize * 2, startY, tileSize * 2);
    scene.add(playerModel);
    
    player = {
        pos: new THREE.Vector3(tileSize * 2, startY, tileSize * 2),
        speed: 0.2,
        tileSize: tileSize
    };
}

function setupBots(tileSize, boxHeight) {
    const botTypes = animals.filter(a => a !== selectedAnimal);
    
    for (let i = 0; i < 15; i++) {
        const type = botTypes[Math.floor(Math.random() * botTypes.length)];
        const modelKey = `animal_${type}`;
        if (!models[modelKey]) continue;

        const botModel = models[modelKey].clone();
        
        const bBox = new THREE.Box3().setFromObject(botModel);
        const bSize = bBox.getSize(new THREE.Vector3());
        const bScale = (boxHeight * 1.2) / (bSize.y || 1);
        botModel.scale.set(bScale, bScale, bScale);

        // Random valid position
        let rx, rz;
        let attempts = 0;
        do {
            rx = Math.floor(Math.random() * (MAP_SIZE - 2)) + 1;
            rz = Math.floor(Math.random() * (MAP_SIZE - 2)) + 1;
            attempts++;
        } while (checkCollision(new THREE.Vector3(rx * tileSize, 0, rz * tileSize)) && attempts < 20);

        botModel.position.set(rx * tileSize, 0, rz * tileSize);
        scene.add(botModel);

        bots.push({
            type: type,
            model: botModel,
            pos: new THREE.Vector3(rx * tileSize, 0, rz * tileSize),
            targetDir: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize(),
            speed: 0.05 + Math.random() * 0.05,
            changeDirTimer: 0
        });
    }
}

// --- Controls ---
window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyW') moveState.forward = true;
    if (e.code === 'KeyS') moveState.backward = true;
    if (e.code === 'KeyA') moveState.left = true;
    if (e.code === 'KeyD') moveState.right = true;
});

window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyW') moveState.forward = false;
    if (e.code === 'KeyS') moveState.backward = false;
    if (e.code === 'KeyA') moveState.left = false;
    if (e.code === 'KeyD') moveState.right = false;
});

function updatePlayer() {
    if (!playerModel) return;

    const direction = new THREE.Vector3();
    if (moveState.forward) direction.z -= 1;
    if (moveState.backward) direction.z += 1;
    if (moveState.left) direction.x -= 1;
    if (moveState.right) direction.x += 1;

    if (direction.length() > 0) {
        direction.normalize();
        const moveDistance = direction.multiplyScalar(player.speed);
        
        const nextX = player.pos.clone().add(new THREE.Vector3(moveDistance.x, 0, 0));
        if (!checkCollision(nextX)) player.pos.x = nextX.x;
        
        const nextZ = player.pos.clone().add(new THREE.Vector3(0, 0, moveDistance.z));
        if (!checkCollision(nextZ)) player.pos.z = nextZ.z;

        const targetRotation = Math.atan2(moveDistance.x, moveDistance.z);
        playerModel.rotation.y = targetRotation;
    }

    // Hover effect (only for flying animals)
    if (selectedAnimal === 'bee' || selectedAnimal === 'parrot') {
        const time = Date.now() * 0.005;
        const hoverOffset = Math.sin(time) * 0.1;
        playerModel.position.copy(player.pos);
        playerModel.position.y += hoverOffset;
    } else {
        playerModel.position.copy(player.pos);
    }

    // Follow camera (closer and more focused)
    const cameraOffset = new THREE.Vector3(0, 5, 7);
    const targetCameraPos = player.pos.clone().add(cameraOffset);
    camera.position.lerp(targetCameraPos, 0.1);
    
    // Look slightly above the player to keep them centered/bottom-centered
    const lookTarget = player.pos.clone().add(new THREE.Vector3(0, 0.5, 0));
    camera.lookAt(lookTarget);
}

function updateBots() {
    bots.forEach(bot => {
        bot.changeDirTimer--;
        if (bot.changeDirTimer <= 0) {
            bot.targetDir.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
            bot.changeDirTimer = 60 + Math.random() * 120;
        }

        const move = bot.targetDir.clone().multiplyScalar(bot.speed);
        const nextPos = bot.pos.clone().add(move);

        if (!checkCollision(nextPos)) {
            bot.pos.copy(nextPos);
            bot.model.position.copy(bot.pos);
            const targetRot = Math.atan2(bot.targetDir.x, bot.targetDir.z);
            bot.model.rotation.y = THREE.MathUtils.lerp(bot.model.rotation.y, targetRot, 0.1);
        } else {
            bot.changeDirTimer = 0; // Force change direction on collision
        }
    });
}

function checkCollision(targetPos) {
    const playerSize = 0.6;
    const playerBox = new THREE.Box3().setFromCenterAndSize(
        new THREE.Vector3(targetPos.x, 1, targetPos.z),
        new THREE.Vector3(playerSize, 2, playerSize)
    );

    for (const obstacle of collidables) {
        if (playerBox.intersectsBox(obstacle)) return true;
    }
    return false;
}

function animate() {
    requestAnimationFrame(animate);
    updatePlayer();
    updateBots();
    renderer.render(scene, camera);
}

loadAssets();

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});
