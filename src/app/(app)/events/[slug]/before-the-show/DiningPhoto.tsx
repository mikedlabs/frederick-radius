"use client";

import { useState } from "react";
import PlaceCardPhoto, { PlaceCardPhotoCredit } from "@/components/place/PlaceCardPhoto";
import {
  recordPlaceCardPhotoResult, selectedPlaceCardPhoto,
  type PlaceCardPhotoPlan, type PlaceCardPhotoState,
} from "@/lib/place-card-photo";

export default function DiningPhoto({ plan }: { plan: PlaceCardPhotoPlan }) {
  const [state, setState] = useState<PlaceCardPhotoState | null>(null);
  const photo = selectedPlaceCardPhoto(plan, state);
  if (!photo) return null;
  return <>
    <PlaceCardPhoto key={photo.src} source={photo} sizes="(max-width: 640px) 100vw, 400px"
      onResult={(src, result) => setState(current => recordPlaceCardPhotoResult(plan, current, src, result))} />
    <PlaceCardPhotoCredit source={photo} loaded={state?.planKey === plan.key && state.loadedSrc === photo.src} touchTarget />
  </>;
}
