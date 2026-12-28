import { METRO_TIMINGS_LINK, nearestStation } from "@turnout/contract/gettingHome";
import { LAST_TRAIN } from "@turnout/contract/metro";
import { OSM_CREDIT, PLACE_HOURS_NOTE, PLACE_KIND_LABELS, PLACE_PHOTO_CHANGES } from "@turnout/contract/places";
import { ArrowLeft, ExternalLink, Navigation } from "lucide-react";
import { areaLabel } from "../../catalog/area.js";
import type { PublishedPlace } from "../../catalog/cityPlace.js";
import { placePhotoPath } from "../placePhoto.js";
import type { EventCard } from "../types.js";
import { Header } from "./Header.js";
import { Card } from "./Listing.js";

const about = ({ kind, area }: PublishedPlace) =>
  area === "other" ? PLACE_KIND_LABELS[kind] : `${PLACE_KIND_LABELS[kind]} · ${areaLabel(area)}`;

function View({ place, first }: { place: PublishedPlace; first: boolean }) {
  const { key, width, height } = place.photo;
  return (
    // The name stands under it, so the picture says nothing of its own.
    <img className="view" src={placePhotoPath(key)} width={width} height={height} alt="" loading={first ? "eager" : "lazy"} />
  );
}

/** /places: somewhere to go alone on any day. */
export function PlacesPage({ places }: { places: PublishedPlace[] }) {
  return (
    <>
      <Header />
      <h1>Places to go on your own</h1>
      <p className="lede">{places.length > 0 ? "In Hyderabad. No event needed." : "There are no places here yet."}</p>
      {places.length > 0 ? (
        <div className="listing">
          {places.map((place, index) => (
            <article className="card place" key={place.slug}>
              <View place={place} first={index === 0} />
              <h2>
                <a href={`/places/${place.slug}`}>{place.name}</a>
              </h2>
              <p className="lede">{about(place)}</p>
              <p>{place.line}</p>
            </article>
          ))}
        </div>
      ) : (
        <a className="link" href="/">
          See what's on
        </a>
      )}
    </>
  );
}

/** /places/<slug>: the photo, the line, what one person can do there, how to get there, and whose photo it is. */
export function PlacePage({ place, nearby }: { place: PublishedPlace; nearby: EventCard[] }) {
  const { photo } = place;
  const station = nearestStation(place);
  return (
    <>
      <Header />
      <a className="link back" href="/places">
        <ArrowLeft className="i" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
        All places
      </a>
      <View place={place} first />
      <h1>{place.name}</h1>
      <p className="lede">{about(place)}</p>
      <p className="description">{place.line}</p>
      <dl>
        <dt>On your own</dt>
        <dd>{place.alone}</dd>
        {place.headsUp ? (
          <>
            <dt>Before you go</dt>
            <dd>{place.headsUp}</dd>
          </>
        ) : null}
        {station ? (
          <>
            <dt>Metro</dt>
            <dd>
              <p>{`${station.title}. ${station.distance}.`}</p>
              <a className="link" href={LAST_TRAIN.url} rel="noopener noreferrer">
                {METRO_TIMINGS_LINK}
              </a>
            </dd>
          </>
        ) : null}
      </dl>
      <p className="actions">
        {place.officialUrl ? (
          <a className="button primary" href={place.officialUrl} rel="noopener noreferrer">
            Official page
            <ExternalLink className="i" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
          </a>
        ) : null}
        <a
          className="button secondary"
          href={`https://www.google.com/maps/search/?api=1&query=${place.lat}%2C${place.lng}`}
          rel="noopener noreferrer"
        >
          <Navigation className="i" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
          Directions
        </a>
      </p>
      <p className="lede">{PLACE_HOURS_NOTE}</p>
      {nearby.length > 0 ? (
        <section aria-labelledby="nearby-heading">
          <h2 id="nearby-heading" className="section-heading">
            On near here
          </h2>
          <div className="listing">
            {nearby.map((row) => (
              <Card key={row.id} row={row} moreDates={0} />
            ))}
          </div>
        </section>
      ) : null}
      <p className="lede">
        {`Photo: ${photo.author}, `}
        <a href={photo.licenceUrl} rel="license noopener noreferrer">
          {photo.licence}
        </a>
        {". "}
        <a href={photo.sourceUrl} rel="noopener noreferrer">
          Source
        </a>
        {`. ${PLACE_PHOTO_CHANGES}.`}
        {place.pointSource === "osm" ? (
          <>
            {" Location: "}
            <a href={OSM_CREDIT.url} rel="noopener noreferrer">
              {OSM_CREDIT.text}
            </a>
            .
          </>
        ) : null}
      </p>
    </>
  );
}
