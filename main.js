const canvas = document.getElementById("viewerCanvas");
const modelInput = document.getElementById("modelInput");
const dropzone = document.querySelector(".upload-dropzone");
const statusText = document.getElementById("statusText");
const statusDetail = document.getElementById("statusDetail");
const fileNameText = document.getElementById("fileName");
const emptyState = document.getElementById("emptyState");
const resetViewBtn = document.getElementById("resetViewBtn");
const modelLibrary = document.getElementById("modelLibrary");
const exitMoveModeBtn = document.getElementById("exitMoveModeBtn");
const movePad = document.getElementById("movePad");

function setStatus(text) {
  statusText.textContent = text;
}

function setStatusDetail(text) {
  statusDetail.textContent = text;
}

function setFilename(text) {
  fileNameText.textContent = text;
  fileNameText.title = text;
}

function pickModelFile(fileList) {
  const files = Array.from(fileList ?? []);
  return (
    files.find((file) => /\.glb$/i.test(file.name)) ??
    files.find((file) => /\.gltf$/i.test(file.name)) ??
    null
  );
}

function updateSelectionInfo(fileList) {
  const modelFile = pickModelFile(fileList);

  if (!modelFile) {
    setStatus("Dosya bekleniyor");
    setFilename("Model secilmedi");
    setStatusDetail("Bir .glb veya .gltf dosyasi secmelisin.");
    return null;
  }

  setFilename(modelFile.name);
  setStatus("Dosya seçildi");
  setStatusDetail("Model yukleniyor. Bittiginde soldaki listede gorunecek.");
  return modelFile;
}

let loadSelectedFiles = null;

modelInput.addEventListener("click", () => {
  modelInput.value = "";
});

dropzone.addEventListener("click", () => {
  modelInput.value = "";
  if (typeof modelInput.showPicker === "function") {
    modelInput.showPicker();
    return;
  }
  modelInput.click();
});

dropzone.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") {
    return;
  }

  event.preventDefault();
  modelInput.value = "";
  if (typeof modelInput.showPicker === "function") {
    modelInput.showPicker();
    return;
  }
  modelInput.click();
});

modelInput.addEventListener("change", (event) => {
  const files = event.target.files;
  const modelFile = updateSelectionInfo(files);
  if (modelFile && loadSelectedFiles) {
    loadSelectedFiles(files);
  }
});

["dragenter", "dragover"].forEach((eventName) => {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.add("is-dragging");
  });
});

["dragleave", "drop"].forEach((eventName) => {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.remove("is-dragging");
  });
});

dropzone.addEventListener("drop", (event) => {
  const files = event.dataTransfer?.files;
  const modelFile = updateSelectionInfo(files);
      if (files?.length) {
        try {
          modelInput.files = files;
        } catch {
          // Some browsers do not allow assigning FileList directly.
        }
      }
      if (modelFile && loadSelectedFiles) {
        loadSelectedFiles(files);
      }
});

async function setupViewer() {
  try {
    setStatus("Viewer yükleniyor");
    setStatusDetail("3D kutuphaneleri indiriliyor...");

    const [
      THREE,
      { OrbitControls },
      { GLTFLoader },
      { RoomEnvironment },
    ] = await Promise.all([
      import("three"),
      import("three/addons/controls/OrbitControls.js"),
      import("three/addons/loaders/GLTFLoader.js"),
      import("three/addons/environments/RoomEnvironment.js"),
    ]);

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1000);
    camera.position.set(2.8, 1.8, 4.6);
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.target.set(0, 0.75, 0);
    controls.minDistance = 0.8;
    controls.maxDistance = 25;

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    scene.add(new THREE.AmbientLight(0xffffff, 1.2));

    const mainLight = new THREE.DirectionalLight(0xffffff, 2.8);
    mainLight.position.set(5, 8, 6);
    scene.add(mainLight);

    const rimLight = new THREE.DirectionalLight(0xa8b0ba, 1.6);
    rimLight.position.set(-5, 4, -6);
    scene.add(rimLight);

    const grid = new THREE.GridHelper(14, 14, 0x9a9a9a, 0x353535);
    grid.position.y = -0.001;
    scene.add(grid);

    const axes = new THREE.AxesHelper(1.6);
    scene.add(axes);

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(10, 64),
      new THREE.MeshStandardMaterial({
        color: 0x101010,
        metalness: 0.12,
        roughness: 0.92,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.002;
    scene.add(ground);

    const selectionHelper = new THREE.BoxHelper(undefined, 0xffffff);
    selectionHelper.visible = false;
    scene.add(selectionHelper);

    const rotationGizmo = new THREE.Group();
    rotationGizmo.visible = false;
    scene.add(rotationGizmo);

    const rotationHitTargets = [];
    let rotationDrag = null;

    function createRotationBar(axis, color, dimensions, hitDimensions) {
      const material = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...dimensions), material);
      mesh.renderOrder = 10;
      mesh.userData.axis = axis;
      rotationGizmo.add(mesh);

      const hitMaterial = new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.001,
        depthTest: false,
      });
      const hitbox = new THREE.Mesh(
        new THREE.BoxGeometry(...hitDimensions),
        hitMaterial,
      );
      hitbox.userData.axis = axis;
      hitbox.renderOrder = 9;
      rotationGizmo.add(hitbox);
      rotationHitTargets.push(hitbox);

      return { mesh, hitbox };
    }

    const xBar = createRotationBar("x", 0xf2f2f2, [1.32, 0.022, 0.022], [1.38, 0.13, 0.13]);
    const yBar = createRotationBar("y", 0xd9d9d9, [0.022, 1.32, 0.022], [0.13, 1.38, 0.13]);
    const zBar = createRotationBar("z", 0xbfbfbf, [0.022, 0.022, 1.32], [0.13, 0.13, 1.38]);

    const loadedEntries = [];
    let selectedEntry = null;
    let nextModelIndex = 1;
    let moveModeActive = false;

    function resizeRenderer() {
      const { clientWidth, clientHeight } = canvas.parentElement;
      if (!clientWidth || !clientHeight) {
        return;
      }

      renderer.setSize(clientWidth, clientHeight, false);
      camera.aspect = clientWidth / clientHeight;
      camera.updateProjectionMatrix();
    }

    function frameObject(object3D) {
      const box = new THREE.Box3().setFromObject(object3D);
      if (box.isEmpty()) {
        controls.target.set(0, 0.75, 0);
        camera.position.set(2.8, 1.8, 4.6);
        controls.update();
        return;
      }

      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxSize = Math.max(size.x, size.y, size.z);
      const fitHeightDistance = maxSize / (2 * Math.tan((Math.PI * camera.fov) / 360));
      const fitWidthDistance = fitHeightDistance / camera.aspect;
      const distance = 1.35 * Math.max(fitHeightDistance, fitWidthDistance);
      const direction = new THREE.Vector3(1, 0.65, 1).normalize();

      controls.target.copy(center);
      camera.position.copy(center).add(direction.multiplyScalar(distance));
      camera.near = Math.max(distance / 100, 0.01);
      camera.far = Math.max(distance * 100, 100);
      camera.updateProjectionMatrix();
      controls.update();
    }

    function prepareModel(root, index) {
      const box = new THREE.Box3().setFromObject(root);
      if (box.isEmpty()) {
        root.position.set(index * 1.4, 0, 0);
        return root;
      }

      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxSize = Math.max(size.x, size.y, size.z);

      root.position.sub(center);

      if (maxSize > 0) {
        const desiredSize = 2.4;
        root.scale.setScalar(desiredSize / maxSize);
      }

      const normalizedBox = new THREE.Box3().setFromObject(root);
      root.position.y -= normalizedBox.min.y;
      root.position.x += index * 1.8;
      return root;
    }

    function renderLibrary() {
      modelLibrary.innerHTML = "";

      if (!loadedEntries.length) {
        const empty = document.createElement("p");
        empty.className = "library-empty";
        empty.textContent = "Henüz yüklenen model yok.";
        modelLibrary.append(empty);
        return;
      }

      loadedEntries.forEach((entry) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = `library-item${selectedEntry?.id === entry.id ? " is-selected" : ""}`;
        button.title = entry.fileName;

        const name = document.createElement("span");
        name.className = "library-name";
        name.textContent = entry.fileName;
        name.title = entry.fileName;

        const meta = document.createElement("span");
        meta.className = "library-meta";
        meta.textContent =
          selectedEntry?.id === entry.id
            ? "Secili model • Zemin ustunde tasima hazir"
            : `Model ${entry.index}`;

        button.append(name, meta);
        button.addEventListener("click", () => {
          selectEntry(entry, true);
        });
        modelLibrary.append(button);
      });
    }

    function updateMoveButtonState() {
      exitMoveModeBtn.disabled = !selectedEntry;
      movePad.classList.toggle("is-disabled", !selectedEntry || !moveModeActive);
    }

    function updateSelectionHelper() {
      if (!selectedEntry || !moveModeActive) {
        selectionHelper.visible = false;
        rotationGizmo.visible = false;
        return;
      }

      const box = new THREE.Box3().setFromObject(selectedEntry.object);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const maxSize = Math.max(size.x, size.y, size.z, 1);
      const barScale = Math.max(0.62, Math.min(1.25, maxSize * 0.28));

      selectionHelper.setFromObject(selectedEntry.object);
      selectionHelper.visible = true;
      rotationGizmo.visible = true;
      rotationGizmo.position.set(center.x, box.max.y + 0.08, center.z);
      rotationGizmo.scale.setScalar(barScale);
      xBar.mesh.position.set(0, 0, 0);
      xBar.hitbox.position.set(0, 0, 0);
      yBar.mesh.position.set(0, 0, 0);
      yBar.hitbox.position.set(0, 0, 0);
      zBar.mesh.position.set(0, 0, 0);
      zBar.hitbox.position.set(0, 0, 0);
    }

    function setMoveMode(active) {
      if (!selectedEntry) {
        moveModeActive = false;
        updateSelectionHelper();
        updateMoveButtonState();
        return;
      }

      moveModeActive = active;

      if (active) {
        setStatus("Taşıma modu");
        setStatusDetail(
          "Secili modeli soldaki tuslarla tasiyabilir, modelin ustundeki cubuklari surukleyerek cevirebilirsin.",
        );
      } else {
        setStatus("Hazır");
        setStatusDetail("Tasima modu kapandi. Model biraktigin yerde kaldi.");
      }

      updateSelectionHelper();
      updateMoveButtonState();
    }

    function selectEntry(entry, enableMove) {
      selectedEntry = entry;
      setFilename(entry.fileName);
      renderLibrary();
      setMoveMode(enableMove);
      emptyState.hidden = loadedEntries.length > 0;
    }

    exitMoveModeBtn.addEventListener("click", () => {
      setMoveMode(false);
    });

    function moveSelectedEntry(direction) {
      if (!selectedEntry || !moveModeActive) {
        return;
      }

      const step = 0.35;

      if (direction === "left") {
        selectedEntry.object.position.x -= step;
      }
      if (direction === "right") {
        selectedEntry.object.position.x += step;
      }
      if (direction === "forward") {
        selectedEntry.object.position.z -= step;
      }
      if (direction === "backward") {
        selectedEntry.object.position.z += step;
      }

      selectedEntry.object.position.y = selectedEntry.baseY;

      const { x, z } = selectedEntry.object.position;
      setStatus("Taşıma modu");
      setStatusDetail(`Konum: X ${x.toFixed(2)} | Z ${z.toFixed(2)} | Model sabit gorunurde.`);
      updateSelectionHelper();
    }

    function updatePointerPosition(event) {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    }

    movePad.querySelectorAll("[data-move]").forEach((button) => {
      button.addEventListener("click", () => {
        moveSelectedEntry(button.dataset.move);
      });
    });

    canvas.addEventListener("pointerdown", (event) => {
      if (!selectedEntry || !moveModeActive || !rotationGizmo.visible) {
        return;
      }

      updatePointerPosition(event);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(rotationHitTargets, false);
      if (!hits.length) {
        return;
      }

      rotationDrag = {
        axis: hits[0].object.userData.axis,
        startX: event.clientX,
        startY: event.clientY,
      };
      controls.enabled = false;
      canvas.style.cursor = "grabbing";
    });

    window.addEventListener("pointermove", (event) => {
      if (!rotationDrag || !selectedEntry || !moveModeActive) {
        return;
      }

      const deltaX = event.clientX - rotationDrag.startX;
      const deltaY = event.clientY - rotationDrag.startY;
      const delta = (deltaX + deltaY) * 0.01;

      selectedEntry.object.rotation[rotationDrag.axis] += delta;
      rotationDrag.startX = event.clientX;
      rotationDrag.startY = event.clientY;

      updateSelectionHelper();
      setStatus("Taşıma modu");
      setStatusDetail(
        `Model ${rotationDrag.axis.toUpperCase()} ekseninde donduruluyor. Cubugu surukleyerek devam edebilirsin.`,
      );
    });

    window.addEventListener("pointerup", () => {
      if (!rotationDrag) {
        return;
      }

      rotationDrag = null;
      controls.enabled = true;
      canvas.style.cursor = "";
    });

    resetViewBtn.addEventListener("click", () => {
      if (selectedEntry) {
        frameObject(selectedEntry.object);
        return;
      }

      controls.target.set(0, 0.75, 0);
      camera.position.set(2.8, 1.8, 4.6);
      controls.update();
    });

    loadSelectedFiles = (fileList) => {
      const files = Array.from(fileList ?? []);
      const modelFile = pickModelFile(files);

      if (!modelFile) {
        setStatus("Geçersiz format");
        setStatusDetail("Bir .glb veya .gltf dosyasi sec.");
        return;
      }

      setStatus("Yükleniyor...");
      setStatusDetail("Model dosyasi sahneye aktariliyor...");

      const manager = new THREE.LoadingManager();
      const loader = new GLTFLoader(manager);
      const resourceUrls = [];
      const fileUrlMap = new Map();

      const resetUrlModifier = () => manager.setURLModifier((url) => url);

      files.forEach((file) => {
        const objectUrl = URL.createObjectURL(file);
        resourceUrls.push(objectUrl);
        fileUrlMap.set(file.name, objectUrl);
        fileUrlMap.set(`./${file.name}`, objectUrl);
        fileUrlMap.set(file.name.replace(/ /g, "%20"), objectUrl);
        fileUrlMap.set(decodeURIComponent(file.name), objectUrl);
      });

      manager.setURLModifier((url) => {
        const normalizedUrl = url.split("/").pop() ?? url;
        return fileUrlMap.get(url) ?? fileUrlMap.get(normalizedUrl) ?? url;
      });

      loader.load(
        fileUrlMap.get(modelFile.name),
        (gltf) => {
          const object = prepareModel(gltf.scene, loadedEntries.length);
          object.traverse((child) => {
            if (child.isMesh) {
              child.castShadow = true;
              child.receiveShadow = true;
            }
          });

          scene.add(object);

          const entry = {
            id: crypto.randomUUID(),
            index: nextModelIndex,
            fileName: modelFile.name,
            object,
            baseY: object.position.y,
            resourceUrls,
          };

          loadedEntries.push(entry);
          nextModelIndex += 1;

          emptyState.hidden = true;
          setStatus("Hazır");
          setStatusDetail("Model yuklendi. Soldaki listeden secip tasiyabilirsin.");
          selectEntry(entry, true);
          modelInput.value = "";
          resetUrlModifier();
        },
        undefined,
        (error) => {
          resourceUrls.forEach((url) => URL.revokeObjectURL(url));
          setStatus("Yükleme hatası");
          setStatusDetail(
            `Detay: ${error?.message ?? "Eksik .bin veya texture dosyasi olabilir."}`,
          );
          modelInput.value = "";
          resetUrlModifier();
        },
      );
    };

    window.resetViewerCamera = () => {
      if (selectedEntry) {
        frameObject(selectedEntry.object);
        return;
      }

      controls.target.set(0, 0.75, 0);
      camera.position.set(2.8, 1.8, 4.6);
      controls.update();
    };

    window.addEventListener("resize", resizeRenderer);

    function animate() {
      controls.update();
      if (selectionHelper.visible && selectedEntry && moveModeActive) {
        selectionHelper.setFromObject(selectedEntry.object);
      }
      renderer.render(scene, camera);
      requestAnimationFrame(animate);
    }

    renderLibrary();
    resizeRenderer();
    animate();

    setStatus("Hazır");
    setStatusDetail("Viewer hazir. Simdi model dosyani secebilirsin.");
  } catch (error) {
    setStatus("Viewer hatası");
    setStatusDetail(
      `3D kutuphane yuklenemedi: ${error?.message ?? "Bilinmeyen hata"}. Internet baglantisini kontrol et.`,
    );
  }
}

setupViewer();
