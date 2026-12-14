package com.aboutshane.contactapi.status;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * The latest daily quality report, read from its metrics.json on GitHub Pages: its verdict for the
 * status endpoint, and its numbers for the résumé. Kept for ten minutes so both answer quickly.
 * A read never holds a request up for long: it waits at most {@link #WAIT} for GitHub Pages, then
 * answers with what it has (the last report read, or nothing) while the read finishes in the
 * background. The site's content requests then gave up after 2.5 s (now 5 s), and a read that once
 * took longer (a fresh server, a slow GitHub Pages) left the résumé showing its written numbers
 * (2026-12-14).
 * A failed read keeps the last good report.
 */
@Component
public class QualityReport {
    private static final Logger log = LoggerFactory.getLogger(QualityReport.class);
    static final Duration KEEP = Duration.ofMinutes(10);
    static final Duration TIMEOUT = Duration.ofSeconds(2);
    static final Duration WAIT = Duration.ofMillis(700);
    /**
     * The status badge isn't waited on (it loads after the page), and it shows the daily result
     * only if it has one: waiting 700 ms there left it without it on a fresh server (the live-site
     * recording, 2026-12-14). So the verdict waits for the read itself, which gives up within
     * 2 s to connect and 2 s to answer.
     */
    static final Duration VERDICT_WAIT = Duration.ofSeconds(5);

    /** The parts of the report the status endpoint shares. */
    public record Verdict(String status, String statusText, String headline, String day, String reportUrl) {}

    private final URI source;
    private final HttpClient http;
    private final ObjectMapper json;
    private final Clock clock;
    private Optional<JsonNode> cached = Optional.empty();
    private Instant fetchedAt = Instant.MIN;
    private CompletableFuture<Void> reading;

    @Autowired
    public QualityReport(@Value("${quality.report-url:https://shane24sweeney.github.io/aboutshane/metrics.json}") String source,
            ObjectMapper json) {
        this(URI.create(source), HttpClient.newBuilder().connectTimeout(TIMEOUT).build(), json, Clock.systemUTC());
    }

    QualityReport(URI source, HttpClient http, ObjectMapper json, Clock clock) {
        this.source = source;
        this.http = http;
        this.json = json;
        this.clock = clock;
    }

    /** The verdict of the latest daily run, or nothing if the report can't be read. */
    public Optional<Verdict> latest() {
        return metrics(VERDICT_WAIT)
                .map(report -> new Verdict(
                        report.path("status").asText(null),
                        report.path("statusText").asText(null),
                        report.path("headline").asText(null),
                        report.path("day").asText(null),
                        report.path("reportUrl").asText(null)))
                .filter(v -> v.status() != null);
    }

    /** The whole metrics.json of the latest daily run, or nothing if it can't be read in {@link #WAIT}. */
    public Optional<JsonNode> metrics() {
        return metrics(WAIT);
    }

    private Optional<JsonNode> metrics(Duration wait) {
        CompletableFuture<Void> pending;
        synchronized (this) {
            Instant now = clock.instant();
            boolean busy = reading != null && !reading.isDone();
            if (!busy && Duration.between(fetchedAt, now).compareTo(KEEP) < 0) return cached;
            if (!busy) {
                fetchedAt = now;
                reading = read();
            }
            pending = reading;
        }
        try {
            pending.get(wait.toMillis(), TimeUnit.MILLISECONDS);
        } catch (TimeoutException slow) {
            log.info("Quality report still loading after {} ms; answering with the last one", wait.toMillis());
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (ExecutionException unexpected) {
            log.warn("Quality report read failed: {}", unexpected.getCause().toString());
        }
        synchronized (this) {
            return cached;
        }
    }

    /** Reads metrics.json without blocking; keeps it if it is a report, keeps the last one if not. */
    private CompletableFuture<Void> read() {
        HttpRequest request = HttpRequest.newBuilder(source).timeout(TIMEOUT).header("Accept", "application/json").GET().build();
        CompletableFuture<HttpResponse<String>> response;
        try {
            response = http.sendAsync(request, HttpResponse.BodyHandlers.ofString());
        } catch (RuntimeException failure) {
            response = CompletableFuture.failedFuture(failure);
        }
        return response.handle((answer, failure) -> {
            try {
                if (failure != null) throw failure;
                if (answer.statusCode() != 200) throw new IllegalStateException("HTTP " + answer.statusCode());
                JsonNode report = json.readTree(answer.body());
                if (!report.isObject()) throw new IllegalStateException("not a report");
                synchronized (this) {
                    cached = Optional.of(report);
                }
            } catch (Throwable problem) {
                log.warn("Quality report unavailable: {}", problem.toString());
            }
            return null;
        });
    }
}
