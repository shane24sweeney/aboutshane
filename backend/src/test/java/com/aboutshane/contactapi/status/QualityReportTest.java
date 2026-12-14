package com.aboutshane.contactapi.status;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicReference;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

class QualityReportTest {
    private final HttpClient http = mock(HttpClient.class);
    private final AtomicReference<Instant> now = new AtomicReference<>(Instant.parse("2026-11-21T12:00:00Z"));
    private final Clock clock = new Clock() {
        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return now.get(); }
    };
    private final QualityReport report = new QualityReport(URI.create("https://example.test/metrics.json"), http, new ObjectMapper(), clock);

    // Typed matchers, so the mocks need no unchecked casts.
    private static HttpResponse.BodyHandler<String> anyHandler() {
        return any();
    }

    private static HttpResponse<String> response(int status, String body) {
        HttpResponse<String> response = mock();
        when(response.statusCode()).thenReturn(status);
        when(response.body()).thenReturn(body);
        return response;
    }

    private void answer(int status, String body) {
        HttpResponse<String> response = response(status, body);
        when(http.sendAsync(any(), anyHandler())).thenReturn(CompletableFuture.completedFuture(response));
    }

    @Test
    void readsTheVerdictAndKeepsItForTenMinutes() {
        answer(200, "{\"status\":\"healthy\",\"statusText\":\"Healthy\",\"headline\":\"All passed\",\"day\":\"Today\",\"reportUrl\":\"https://r/\",\"kpis\":[]}");

        assertThat(report.latest()).hasValueSatisfying(v -> assertThat(v.headline()).isEqualTo("All passed"));
        now.set(now.get().plus(Duration.ofMinutes(9)));
        report.latest();
        verify(http, times(1)).sendAsync(any(), anyHandler());

        now.set(now.get().plus(Duration.ofMinutes(2)));
        report.latest();
        verify(http, times(2)).sendAsync(any(), anyHandler());
    }

    @Tag("negative")
    @Test
    void leavesTheVerdictOutWhenTheReportIsDown() {
        when(http.sendAsync(any(), anyHandler())).thenReturn(CompletableFuture.failedFuture(new IOException("connection refused")));
        assertThat(report.latest()).isEmpty();
    }

    @Tag("negative")
    @Test
    void leavesTheVerdictOutForAnErrorOrUnexpectedJson() {
        answer(503, "unavailable");
        assertThat(report.latest()).isEmpty();
        now.set(now.get().plus(Duration.ofMinutes(11)));
        answer(200, "{\"something\":\"else\"}");
        assertThat(report.latest()).isEmpty();
    }

    @Test
    void sharesTheWholeReportFromTheSameRead() {
        answer(200, "{\"status\":\"healthy\",\"development\":{\"ui\":{\"total\":124}}}");
        assertThat(report.metrics()).hasValueSatisfying(m -> assertThat(m.at("/development/ui/total").asInt()).isEqualTo(124));
        assertThat(report.latest()).hasValueSatisfying(v -> assertThat(v.status()).isEqualTo("healthy"));
        verify(http, times(1)).sendAsync(any(), anyHandler());
    }

    @Tag("negative")
    @Test
    void ignoresAReportThatIsNotAnObject() {
        answer(200, "[1, 2, 3]");
        assertThat(report.metrics()).isEmpty();
        assertThat(report.latest()).isEmpty();
    }

    @Test
    void neverHoldsARequestUpForASlowReport() {
        // given GitHub Pages that hasn't answered yet
        CompletableFuture<HttpResponse<String>> slow = new CompletableFuture<>();
        when(http.sendAsync(any(), anyHandler())).thenReturn(slow);
        // when the report is asked for, it answers within the wait, with nothing yet
        long started = System.nanoTime();
        assertThat(report.metrics()).isEmpty();
        assertThat(Duration.ofNanos(System.nanoTime() - started)).isLessThan(QualityReport.WAIT.plusMillis(500));
        // and a second request while it is still loading starts no second read
        assertThat(report.metrics()).isEmpty();
        verify(http, times(1)).sendAsync(any(), anyHandler());
        // then once it arrives, the next request has it
        HttpResponse<String> arrived = response(200, "{\"status\":\"healthy\"}");
        slow.complete(arrived);
        assertThat(report.latest()).hasValueSatisfying(v -> assertThat(v.status()).isEqualTo("healthy"));
    }

    @Tag("negative")
    @Test
    void keepsTheLastGoodReportWhenARefreshFails() {
        answer(200, "{\"status\":\"healthy\"}");
        assertThat(report.latest()).isPresent();
        now.set(now.get().plus(Duration.ofMinutes(11)));
        when(http.sendAsync(any(), anyHandler())).thenReturn(CompletableFuture.failedFuture(new IOException("timed out")));
        assertThat(report.latest()).hasValueSatisfying(v -> assertThat(v.status()).isEqualTo("healthy"));
    }

    @Tag("negative")
    @Test
    void survivesAClientThatThrowsOutright() {
        when(http.sendAsync(any(), anyHandler())).thenThrow(new IllegalArgumentException("bad request"));
        assertThat(report.metrics()).isEmpty();
    }

    @Test
    void theVerdictWaitsForASlowReadThatTheResumeDoesNot() {
        // given GitHub Pages that answers after 1.5 s, slower than the résumé's wait
        CompletableFuture<HttpResponse<String>> slow = new CompletableFuture<>();
        when(http.sendAsync(any(), anyHandler())).thenReturn(slow);
        HttpResponse<String> arrived = response(200, "{\"status\":\"healthy\"}");
        CompletableFuture.delayedExecutor(1500, java.util.concurrent.TimeUnit.MILLISECONDS).execute(() -> slow.complete(arrived));
        // then the résumé's read answers without it, and the status badge's verdict waits for it
        assertThat(report.metrics()).isEmpty();
        assertThat(report.latest()).hasValueSatisfying(v -> assertThat(v.status()).isEqualTo("healthy"));
        verify(http, times(1)).sendAsync(any(), anyHandler());
    }
}
