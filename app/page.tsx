"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, ThreeEvent, useThree } from "@react-three/fiber";
import { OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { collection, doc, getDocs, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";

type ViewMode = "2d" | "3d";

type ModelData = {
  id: string;
  path: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: number;
};

function SceneModel({
  id,
  path,
  position,
  rotation,
  scale,
  isSelected,
  onSelect,
  onPointerDownModel,
  registerRef,
}: {
  id: string;
  path: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: number;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onPointerDownModel: (
    id: string,
    e: ThreeEvent<PointerEvent>
  ) => void;
  registerRef: (id: string, ref: THREE.Group | null) => void;
}) {
  const gltf = useGLTF(path);
  const groupRef = useRef<THREE.Group>(null);

  const clonedScene = useMemo(() => gltf.scene.clone(), [gltf.scene]);

  const markerY = useMemo(() => {
    const box = new THREE.Box3().setFromObject(clonedScene);
    const size = new THREE.Vector3();
    box.getSize(size);
    return size.y + 0.4;
  }, [clonedScene]);

  useEffect(() => {
    registerRef(id, groupRef.current);
    return () => registerRef(id, null);
  }, [id, registerRef]);

  return (
    <group
      ref={groupRef}
      position={position}
      rotation={rotation}
      scale={scale}
      onPointerDown={(e) => {
        e.stopPropagation();
        onSelect(id);
        onPointerDownModel(id, e);
      }}
    >
      <primitive object={clonedScene} />
      {isSelected && (
        <mesh position={[0, markerY, 0]}>
          <sphereGeometry args={[0.15, 16, 16]} />
          <meshStandardMaterial color="orange" />
        </mesh>
      )}
    </group>
  );
}

function Floor({
  onDragMove,
}: {
  onDragMove: (e: ThreeEvent<PointerEvent>) => void;
}) {
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      receiveShadow
      onPointerMove={onDragMove}
    >
      <planeGeometry args={[20, 20]} />
      <meshStandardMaterial color="#e7e5e4" />
    </mesh>
  );
}

function CameraController({ viewMode }: { viewMode: ViewMode }) {
  const { camera } = useThree();

  useEffect(() => {
    if (viewMode === "3d") {
      camera.position.set(8, 6, 10);
      camera.lookAt(0, 0, 0);
    } else {
      camera.position.set(0, 12, 0.01);
      camera.lookAt(0, 0, 0);
    }

    camera.updateProjectionMatrix();
  }, [camera, viewMode]);

  return null;
}

function SceneControls({
  viewMode,
  cameraLocked,
}: {
  viewMode: ViewMode;
  cameraLocked: boolean;
}) {
  const controlsRef = useRef<any>(null);

  useEffect(() => {
    if (!controlsRef.current) return;

    if (cameraLocked) {
      controlsRef.current.enabled = false;
      return;
    }

    controlsRef.current.enabled = true;

    if (viewMode === "2d") {
      controlsRef.current.enableRotate = false;
      controlsRef.current.enablePan = true;
      controlsRef.current.enableZoom = true;
    } else {
      controlsRef.current.enableRotate = true;
      controlsRef.current.enablePan = true;
      controlsRef.current.enableZoom = true;
    }
  }, [viewMode, cameraLocked]);

  return <OrbitControls ref={controlsRef} target={[0, 0, 0]} />;
}

function ActionButton({
  children,
  onClick,
  disabled = false,
  variant = "dark",
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  variant?: "dark" | "blue" | "ghost";
}) {
  const styles = {
    dark: "bg-zinc-900 text-white hover:bg-zinc-800",
    blue: "bg-blue-600 text-white hover:bg-blue-500",
    ghost: "bg-white text-zinc-800 hover:bg-zinc-100 border border-zinc-200",
  };

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`rounded-xl px-4 py-2.5 text-sm font-medium shadow-sm transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${styles[variant]}`}
    >
      {children}
    </button>
  );
}

export default function HomePage() {
  const [viewMode, setViewMode] = useState<ViewMode>("3d");
  const [cameraLocked, setCameraLocked] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [models, setModels] = useState<ModelData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [collisionMessage, setCollisionMessage] = useState("");
  const [pendingDragId, setPendingDragId] = useState<string | null>(null);

  const modelRefs = useRef<Record<string, THREE.Group | null>>({});
  const dragStartPointRef = useRef<{ x: number; y: number } | null>(null);
  const dragThreshold = 6;

  useEffect(() => {
    const fetchModels = async () => {
      try {
        const snapshot = await getDocs(collection(db, "sceneObjects"));
        const items = snapshot.docs.map((snapshotDoc) => {
          const data = snapshotDoc.data() as Omit<ModelData, "id"> & {
            id?: string;
          };

          return {
            id: data.id ?? snapshotDoc.id,
            path: data.path,
            position: data.position,
            rotation: data.rotation,
            scale: data.scale,
          } as ModelData;
        });

        setModels(items);
      } catch (error) {
        console.error("Error loading models:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchModels();
  }, []);

  const registerModelRef = (id: string, ref: THREE.Group | null) => {
    modelRefs.current[id] = ref;
  };

  const saveModelRotation = async (
    modelId: string,
    rotation: [number, number, number]
  ) => {
    try {
      await updateDoc(doc(db, "sceneObjects", modelId), {
        rotation,
      });
    } catch (error) {
      console.error("Error saving rotation:", error);
    }
  };

  const saveModelPosition = async (
    modelId: string,
    position: [number, number, number]
  ) => {
    try {
      await updateDoc(doc(db, "sceneObjects", modelId), {
        position,
      });
    } catch (error) {
      console.error("Error saving position:", error);
    }
  };

  const checkCollision = (
    movingId: string,
    newPosition: [number, number, number]
  ) => {
    const movingRef = modelRefs.current[movingId];
    if (!movingRef) return false;

    const originalPosition = movingRef.position.clone();

    movingRef.position.set(newPosition[0], newPosition[1], newPosition[2]);
    movingRef.updateWorldMatrix(true, true);
    const movingBox = new THREE.Box3().setFromObject(movingRef);

    movingRef.position.copy(originalPosition);
    movingRef.updateWorldMatrix(true, true);

    for (const model of models) {
      if (model.id === movingId) continue;

      const otherRef = modelRefs.current[model.id];
      if (!otherRef) continue;

      otherRef.updateWorldMatrix(true, true);
      const otherBox = new THREE.Box3().setFromObject(otherRef);

      if (movingBox.intersectsBox(otherBox)) {
        return true;
      }
    }

    return false;
  };

  const rotateSelectedModel = async (direction: "left" | "right") => {
  if (!selectedId) return;

  const selectedModel = models.find((model) => model.id === selectedId);
  if (!selectedModel) return;

  const step = Math.PI / 12;
  const currentY = selectedModel.rotation[1];
  const newY = direction === "left" ? currentY - step : currentY + step;

  const newRotation: [number, number, number] = [
    selectedModel.rotation[0],
    newY,
    selectedModel.rotation[2],
  ];

  if (checkRotationCollision(selectedId, newRotation)) {
    setCollisionMessage("Rotation blocked: models cannot overlap.");
    return;
  }

  setCollisionMessage("");

  setModels((prev) =>
    prev.map((model) =>
      model.id === selectedId ? { ...model, rotation: newRotation } : model
    )
  );

  await saveModelRotation(selectedId, newRotation);
};

  const handlePointerDownModel = (
    id: string,
    e: ThreeEvent<PointerEvent>
  ) => {
    setPendingDragId(id);
    setCollisionMessage("");
    dragStartPointRef.current = {
      x: e.clientX,
      y: e.clientY,
    };
  };

  const handleDragMove = (e: ThreeEvent<PointerEvent>) => {
    if (!pendingDragId && !draggingId) return;

    e.stopPropagation();

    if (!draggingId && pendingDragId && dragStartPointRef.current) {
      const dx = e.clientX - dragStartPointRef.current.x;
      const dy = e.clientY - dragStartPointRef.current.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance < dragThreshold) return;

      setDraggingId(pendingDragId);
      setPendingDragId(null);
    }

    const activeId = draggingId ?? pendingDragId;
    if (!activeId) return;

    const newPosition: [number, number, number] = [e.point.x, 0, e.point.z];

    if (checkCollision(activeId, newPosition)) {
      setCollisionMessage("Models cannot overlap.");
      return;
    }

    setCollisionMessage("");

    setModels((prev) =>
      prev.map((model) =>
        model.id === activeId ? { ...model, position: newPosition } : model
      )
    );
  };

  const checkRotationCollision = (
  modelId: string,
  newRotation: [number, number, number]
) => {
  const movingRef = modelRefs.current[modelId];
  if (!movingRef) return false;

  const originalRotation = movingRef.rotation.clone();

  movingRef.rotation.set(newRotation[0], newRotation[1], newRotation[2]);
  movingRef.updateWorldMatrix(true, true);
  const movingBox = new THREE.Box3().setFromObject(movingRef);

  movingRef.rotation.copy(originalRotation);
  movingRef.updateWorldMatrix(true, true);

  for (const model of models) {
    if (model.id === modelId) continue;

    const otherRef = modelRefs.current[model.id];
    if (!otherRef) continue;

    otherRef.updateWorldMatrix(true, true);
    const otherBox = new THREE.Box3().setFromObject(otherRef);

    if (movingBox.intersectsBox(otherBox)) {
      return true;
    }
  }

  return false;
};

  const handlePointerUp = async () => {
    if (draggingId) {
      const model = models.find((m) => m.id === draggingId);
      if (model) {
        await saveModelPosition(draggingId, model.position);
      }
    }

    setDraggingId(null);
    setPendingDragId(null);
    dragStartPointRef.current = null;
  };

  if (isLoading) {
    return (
      <main className="grid h-screen w-screen place-items-center bg-gradient-to-br from-zinc-100 to-zinc-200">
        <div className="rounded-2xl bg-white/80 px-6 py-4 text-zinc-700 shadow-lg backdrop-blur">
          Loading scene...
        </div>
      </main>
    );
  }

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-gradient-to-br from-zinc-100 via-stone-100 to-zinc-200">
      <div className="absolute left-4 top-4 z-10 max-w-[calc(100vw-2rem)] rounded-2xl border border-white/60 bg-white/80 p-4 shadow-xl backdrop-blur-md">
        <div className="mb-3 flex flex-wrap gap-2">
          <ActionButton
            onClick={() => rotateSelectedModel("left")}
            disabled={!selectedId}
            variant="dark"
          >
            Rotate Left
          </ActionButton>

          <ActionButton
            onClick={() => rotateSelectedModel("right")}
            disabled={!selectedId}
            variant="dark"
          >
            Rotate Right
          </ActionButton>

          <ActionButton
            onClick={() => setViewMode((prev) => (prev === "3d" ? "2d" : "3d"))}
            variant="blue"
          >
            Switch to {viewMode === "3d" ? "2D" : "3D"}
          </ActionButton>

          <ActionButton
            onClick={() => setCameraLocked((prev) => !prev)}
            variant="ghost"
          >
            {cameraLocked ? "Unlock Camera" : "Lock Camera"}
          </ActionButton>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-zinc-700">
          <div>
            <span className="font-semibold text-zinc-900">View:</span>{" "}
            {viewMode.toUpperCase()}
          </div>
          <div>
            <span className="font-semibold text-zinc-900">Camera:</span>{" "}
            {cameraLocked ? "Locked" : "Free"}
          </div>
          <div>
            <span className="font-semibold text-zinc-900">Selected:</span>{" "}
            {selectedId ?? "None"}
          </div>
        </div>

        {collisionMessage && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
            {collisionMessage}
          </div>
        )}
      </div>

      <Canvas
        shadows
        camera={{ position: [8, 6, 10], fov: 50 }}
        onPointerMissed={() => setSelectedId(null)}
        onPointerUp={handlePointerUp}
      >
        <CameraController viewMode={viewMode} />

        <ambientLight intensity={0.85} />
        <directionalLight position={[5, 10, 5]} intensity={1.2} castShadow />

        <Suspense fallback={null}>
          {models.map((model) => (
            <SceneModel
              key={model.id}
              id={model.id}
              path={model.path}
              position={model.position}
              rotation={model.rotation}
              scale={model.scale}
              isSelected={selectedId === model.id}
              onSelect={setSelectedId}
              onPointerDownModel={handlePointerDownModel}
              registerRef={registerModelRef}
            />
          ))}
        </Suspense>

        <Floor onDragMove={handleDragMove} />
        <gridHelper args={[20, 20, "#9ca3af", "#d1d5db"]} />
        <SceneControls viewMode={viewMode} cameraLocked={cameraLocked} />
      </Canvas>
    </main>
  );
}