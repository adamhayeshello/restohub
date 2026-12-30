"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useMemo, useRef } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, Html } from "@react-three/drei";
import * as THREE from "three";
import { tableColor } from "./floor";

// Floor is defined in metres (10 x 8). Each table module is measured with
// THREE.Box3 and scaled to a consistent target width, then re-measured.
function normalizeToWidth(obj: THREE.Object3D, targetWidth: number) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  box.getSize(size);
  if (size.x > 0) { const f = targetWidth / size.x; obj.scale.set(f, f, f); }
  const verify = new THREE.Box3().setFromObject(obj);
  const v = new THREE.Vector3(); verify.getSize(v);
  return v.x;
}
function TableModule({ t, dim, selected, onSelect }: any) {
  const group = useRef<THREE.Group>(null);
  const target = t.seats >= 8 ? 2.1 : t.seats >= 6 ? 1.8 : 1.55;
  const x = (t.posX / 100) * 10 - 5;
  const z = (t.posY / 100) * 8 - 4;
  const chairs = Math.min(t.seats, 8);
  return (
    <group position={[x, 0, z]} onClick={e => { e.stopPropagation(); onSelect?.(t); }}>
      <group ref={g => { if (g && !g.userData.done) { g.userData.done = true; normalizeToWidth(g, target); } }}>
        <mesh position={[0, 0.45, 0]} castShadow>
          <boxGeometry args={[1.2, 0.08, 0.8]} />
          <meshStandardMaterial color={tableColor[t.status]} transparent opacity={dim ? 0.25 : 1} roughness={0.35} />
        </mesh>
        <mesh position={[0, 0.22, 0]}><boxGeometry args={[0.12, 0.44, 0.12]} /><meshStandardMaterial color="#4a3220" /></mesh>
        {Array.from({ length: chairs }).map((_, i) => {
          const side = i % 2 === 0 ? -0.62 : 0.62;
          const cx = -0.45 + Math.floor(i / 2) * 0.3;
          return (
            <mesh key={i} position={[cx, 0.25, side]} castShadow>
              <boxGeometry args={[0.24, 0.5, 0.24]} />
              <meshStandardMaterial color="#7c5a36" transparent opacity={dim ? 0.25 : 1} roughness={0.6} />
            </mesh>
          );
        })}
      </group>
      {selected && <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[target * 0.62, target * 0.72, 40]} /><meshBasicMaterial color="#f59e0b" /></mesh>}
      <Html center position={[0, 1.05, 0]} style={{ pointerEvents: "none" }}>
        <div style={{ background: "rgba(34,22,16,.85)", color: "#fff7ed", padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", opacity: dim ? 0.3 : 1 }}>{t.name} · {t.seats}</div>
      </Html>
    </group>
  );
}
export default function Floor3D({ tables, dimIds, onSelect, selectedId }: any) {
  const dimSet = useMemo(() => new Set(dimIds || []), [dimIds]);
  return (
    <div className="h-80 w-full">
      <Canvas shadows camera={{ position: [0, 8.5, 8.5], fov: 45 }} dpr={[1, 1.75]}>
        <ambientLight intensity={0.75} />
        <directionalLight position={[5, 9, 4]} intensity={1.6} castShadow />
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[10, 8]} />
          <meshStandardMaterial color="#3b2817" roughness={0.9} />
        </mesh>
        <mesh position={[0, 0.5, -3.9]}><boxGeometry args={[10, 1, 0.2]} /><meshStandardMaterial color="#5a3d22" /></mesh>
        {tables.map((t: any) => <TableModule key={t.id} t={t} dim={dimSet.has(t.id)} selected={selectedId === t.id} onSelect={onSelect} />)}
        <OrbitControls enablePan={false} minDistance={5} maxDistance={16} maxPolarAngle={Math.PI / 2.15} />
      </Canvas>
      <p className="px-3 pb-2 text-[11px] text-amber-100/60">Drag to rotate · scroll/pinch to zoom · tap a table · floor 10×8 m, tables Box3-measured to consistent width</p>
    </div>
  );
}
