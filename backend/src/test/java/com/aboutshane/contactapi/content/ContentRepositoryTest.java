package com.aboutshane.contactapi.content;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.UncheckedIOException;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import com.aboutshane.contactapi.content.SiteContent.Profile;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.JsonDeserializer;
import com.fasterxml.jackson.databind.JsonMappingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.module.SimpleModule;

/** Guards the content files themselves: complete, no blanks, no PDF paste artifacts. */
class ContentRepositoryTest {
    private final ContentRepository content = new ContentRepository(new ObjectMapper());

    @Test
    void everyResumeEntryIsComplete() {
        // given the content files, loaded as the API serves them
        // when the resume is read, then every role has a title, company, dates, logo and highlights
        assertThat(content.resume()).allSatisfy(entry -> {
            assertThat(entry.role()).isNotBlank();
            assertThat(entry.company()).isNotBlank();
            assertThat(entry.dates()).matches("(19|20)\\d{2}( – ((19|20)\\d{2}|Present))?");
            assertThat(entry.logo()).isNotBlank();
            assertThat(entry.highlights()).isNotNull().allSatisfy(line -> assertThat(line).isNotBlank());
        });
    }

    @Test
    void everyTestimonialHasANameTitleAndQuote() {
        // given the content files
        // when the testimonials are read, then each has a name, title and quote
        assertThat(content.testimonials()).allSatisfy(testimonial -> {
            assertThat(testimonial.name()).isNotBlank();
            assertThat(testimonial.title()).isNotBlank();
            assertThat(testimonial.recommendation()).isNotBlank();
        });
    }

    @Test
    void everyImageHasAltText() {
        // given the content files
        // when the charity and education pages are read, then every image has text describing it
        assertThat(content.charity()).allSatisfy(event -> assertThat(event.alt()).isNotBlank());
        assertThat(content.education()).allSatisfy(degree -> assertThat(degree.school()).isNotBlank());
    }

    @Test
    void everyCampusPhotoCarriesTheCreditItsLicenceRequires() {
        // given the content files
        // when the education page is read, then each campus photo names its photographer and links its source and licence
        assertThat(content.education()).allSatisfy(degree -> {
            var campus = degree.campus();
            assertThat(campus.image()).isNotBlank();
            assertThat(campus.alt()).isNotBlank();
            assertThat(campus.author()).isNotBlank();
            assertThat(campus.source().href()).startsWith("https://commons.wikimedia.org/wiki/File:");
            assertThat(campus.license().href()).startsWith("https://creativecommons.org/licenses/");
            assertThat(campus.license().label()).startsWith("CC ");
        });
    }

    @Test
    void everyRaceResultIsCompleteAndNewestFirst() {
        // given the content files
        // when the running page is read
        List<LocalDate> dates = content.running().races().stream().map(race -> LocalDate.parse(race.date())).toList();
        // then every race has its details, a plausible time and pace, and a place within the field
        assertThat(content.running().profile().href()).startsWith("https://www.athlinks.com/athletes/");
        assertThat(content.running().races()).isNotEmpty().allSatisfy(race -> {
            assertThat(race.event()).isNotBlank();
            assertThat(race.location()).isNotBlank();
            assertThat(race.distance()).isNotBlank();
            assertThat(race.time()).matches("(\\d{1,2}:)?[0-5]?\\d:[0-5]\\d");
            assertThat(race.pace()).matches("\\d{1,2}:[0-5]\\d");
            assertThat(race.place()).isBetween(1, race.finishers());
            assertThat(RunningStats.miles(race.distance())).as("miles in \"%s\"", race.distance()).isPositive();
        });
        // and the races are listed newest first
        assertThat(dates).isSortedAccordingTo(Comparator.reverseOrder());
    }

    @Test
    void everyRaceIsPlacedOnTheMapWhereItsTownIs() {
        // given the content files
        // when the running page is read
        var races = content.running().races();

        // then every race has coordinates in the contiguous United States
        assertThat(races).allSatisfy(race -> {
            assertThat(race.lat()).as("latitude of %s", race.location()).isBetween(24.0, 50.0);
            assertThat(race.lng()).as("longitude of %s", race.location()).isBetween(-125.0, -66.0);
        });
        // and races in the same town share one pin
        races.stream().collect(java.util.stream.Collectors.groupingBy(SiteContent.RaceResult::location)).forEach((town, inTown) ->
                assertThat(inTown).as("coordinates for %s", town)
                        .extracting(SiteContent.RaceResult::lat, SiteContent.RaceResult::lng)
                        .containsOnly(org.assertj.core.groups.Tuple.tuple(inTown.get(0).lat(), inTown.get(0).lng())));
    }

    @Test
    void contentHasNoCopyPasteArtifacts() throws Exception {
        // given every content page
        // when it is written out as text
        String all = new ObjectMapper().writeValueAsString(new Object[] {
            content.profile(), content.about(), content.resume(), content.testimonials(), content.education(), content.charity(), content.running(),
        });
        // then none of the broken characters a PDF copy leaves behind appear
        assertThat(all).doesNotContain("tesDng", "SoMware", "ﬀ", "ﬁ", "ﬂ", "•");
    }

    @Test
    @Tag("negative")
    void contentThatCannotBeReadStopsTheApiFromStartingAndNamesTheFile() {
        // given a content file that can't be read (here the profile, as a corrupt file would fail)
        ObjectMapper mapper = new ObjectMapper().registerModule(new SimpleModule().addDeserializer(Profile.class, new JsonDeserializer<>() {
            @Override
            public Profile deserialize(JsonParser parser, DeserializationContext context) throws JsonMappingException {
                throw JsonMappingException.from(parser, "unreadable");
            }
        }));
        // when the API loads its content, then it fails at startup, naming the file
        assertThatThrownBy(() -> new ContentRepository(mapper))
            .isInstanceOf(UncheckedIOException.class)
            .hasMessage("Could not load content/profile.json");
    }
}
