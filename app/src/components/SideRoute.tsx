import { useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { pinSide, useAppStore, Side } from '@state/appStore.tsx';

export default function SideRoute({ side }: { side: Side }) {
  const setSide = useAppStore((state) => state.setSide);
  useEffect(() => {
    pinSide();
    setSide(side);
  }, [side, setSide]);
  return <Navigate to="/" replace />;
}
