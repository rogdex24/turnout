import type { Place } from "@turnout/contract/places";
import { Image } from "expo-image";
import { View } from "react-native";
import { places as copy } from "@/copy/places";
import { placeKindLine } from "@/model/places";
import { SHADOW } from "@/screens/home/EventCard";
import { TouchCard, TouchLight } from "@/screens/home/TouchCard";
import { usePhoto } from "@/ui/Poster";
import { PosterArt } from "@/ui/PosterArt";
import { Text } from "@/ui/primitives/Text";
import { displayFaceStyle } from "@/ui/textScale";

export interface PlaceCardProps {
  place: Place;
  /** How far it is ("2.1 km"), when the person lets the app know where they are. */
  distance: string | null;
  onPress: (slug: string) => void;
}

/** A place: its photo cropped to 3 to 2, then the name, the kind and the area, and the line. */
export function PlaceCard({ place, distance, onPress }: PlaceCardProps) {
  const { photo, onPhotoError } = usePhoto(place.photo.url);
  const kind = placeKindLine(place);
  return (
    <TouchCard
      label={copy.cardLabel([place.name, kind, distance, place.line.replace(/\.$/, "")])}
      testID={`place-card-${place.slug}`}
      onPress={() => onPress(place.slug)}
      className="mx-4 mb-6"
    >
      {(touch) => (
        <View className="overflow-hidden rounded-featured bg-surface-raised" style={{ boxShadow: SHADOW }}>
          <View className="overflow-hidden bg-stage-raised" style={{ aspectRatio: 3 / 2 }}>
            {photo ? (
              <Image
                source={{ uri: photo }}
                // A recycled card clears the last place's photo at once.
                recyclingKey={photo}
                contentFit="cover"
                transition={{ duration: 200, skipOnCacheHit: "all" }}
                accessible={false}
                onError={onPhotoError}
                style={{ flex: 1 }}
                testID="place-photo"
              />
            ) : (
              <PosterArt title={place.name} category="other" height={220} />
            )}
            <TouchLight touch={touch} />
          </View>
          <View className="gap-1 px-4 pb-4 pt-3">
            <Text
              variant="display"
              className="font-display font-extrabold uppercase text-on-photo"
              style={displayFaceStyle("display-poster", 30)}
            >
              {place.name}
            </Text>
            <Text variant="meta" tabular className="text-muted">
              {distance === null ? kind : `${kind}, ${distance}`}
            </Text>
            <Text variant="body" className="pt-1">
              {place.line}
            </Text>
          </View>
        </View>
      )}
    </TouchCard>
  );
}
