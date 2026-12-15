import { PHOTOS, PLACES } from "../about/photos";
import { Link } from "../components/Link";
import { useTitle } from "../hooks";

/** Why the app exists. Open to everyone, signed in or not. */
export function About() {
  useTitle("About");
  const places = PLACES.map((place) => ({ place, photos: PHOTOS.filter((p) => p.place === place) })).filter(
    (group) => group.photos.length > 0,
  );

  return (
    <main className="screen about">
      <Link to={{ name: "home" }} className="back-link">
        ‹ Back
      </Link>
      <h1>About Ba's Recipes</h1>
      <p>I built Ba's Recipes for my sister, Madison.</p>
      <p>
        It is a place for her to write down the recipes she learned from Ba, one dish at a time, so they can be passed on
        and never lost. When the book is ready, it can be printed and kept on a shelf.
      </p>
      <p className="about__signature">Roe</p>

      {places.length > 0 && (
        <section aria-labelledby="about-places">
          <h2 id="about-places">{PLACES.join(", ").replace(/, ([^,]*)$/, " and $1")}</h2>
          {places.map(({ place, photos }) => (
            <section key={place} className="about__place">
              <h3>{place}</h3>
              {photos.map((photo) => (
                <figure key={photo.src} className="about__photo">
                  <img src={photo.src} alt={photo.alt} loading="lazy" decoding="async" />
                  {(photo.caption || photo.credit) && (
                    <figcaption>
                      {photo.caption}
                      {photo.credit && <span className="about__credit">{photo.credit}</span>}
                    </figcaption>
                  )}
                </figure>
              ))}
            </section>
          ))}
        </section>
      )}
    </main>
  );
}
