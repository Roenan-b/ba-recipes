import { GROUPS, PHOTOS, type PhotoCredit } from "../about/photos";
import { Link } from "../components/Link";
import { useTitle } from "../hooks";

/** Why the app exists. Open to everyone, signed in or not. */
export function About() {
  useTitle("About");
  const groups = GROUPS.map((group) => ({ group, photos: PHOTOS.filter((p) => p.group === group) })).filter(
    (g) => g.photos.length > 0,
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

      {groups.length > 0 && (
        <section aria-labelledby="about-photos">
          <h2 id="about-photos">Photos from Vietnam</h2>
          {groups.map(({ group, photos }) => (
            <section key={group} className="about__place">
              <h3>{group}</h3>
              {photos.map((photo) => (
                <figure key={photo.src} className="about__photo">
                  <img
                    src={photo.src}
                    alt={photo.alt}
                    width={photo.width}
                    height={photo.height}
                    loading="lazy"
                    decoding="async"
                  />
                  {(photo.caption || photo.credit) && (
                    <figcaption>
                      {photo.caption}
                      {photo.credit && <Credit credit={photo.credit} />}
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

/** Author, license and source for a photo that is not Roe's own. */
function Credit({ credit }: { credit: PhotoCredit }) {
  return (
    <span className="about__credit">
      Photo by{" "}
      <a href={credit.sourceUrl} target="_blank" rel="noopener noreferrer">
        {credit.author}
      </a>
      ,{" "}
      {credit.licenseUrl ? (
        <a href={credit.licenseUrl} target="_blank" rel="noopener noreferrer">
          {credit.license}
        </a>
      ) : (
        credit.license
      )}
      , via {credit.sourceName}.{credit.changes ? ` ${credit.changes}` : ""}
    </span>
  );
}
