package com.aurumai.api;

import static org.hamcrest.Matchers.greaterThan;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class AdminBackfillApiTest {

    private static final String BODY = "{\"timeframe\":\"15m\",\"from\":\"2024-06-03T00:00:00Z\",\"to\":\"2024-06-07T00:00:00Z\"}";

    @Autowired private MockMvc mvc;

    @Test
    void rejectsRequestsWithoutTheAdminToken() throws Exception {
        mvc.perform(post("/api/v1/admin/market/backfill").contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/market/backfill").header("X-Admin-Token", "wrong")
                        .contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isForbidden());
    }

    @Test
    void backfillsARangeAndIsIdempotent() throws Exception {
        mvc.perform(post("/api/v1/admin/market/backfill").header("X-Admin-Token", "test-admin-token")
                        .contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.completed").value(true))
                .andExpect(jsonPath("$.inserted").value(385))   // Mon 00:00 .. Fri 00:00 inclusive, 96 per day
                .andExpect(jsonPath("$.rejected").value(0));

        mvc.perform(post("/api/v1/admin/market/backfill").header("X-Admin-Token", "test-admin-token")
                        .contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.inserted").value(0));

        mvc.perform(get("/api/v1/market/candles").param("timeframe", "15m")
                        .param("from", "2024-06-03T00:00:00Z").param("to", "2024-06-07T00:00:00Z").param("limit", "5000"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.count", greaterThan(380)));
    }

    @Test
    void validatesTheRange() throws Exception {
        mvc.perform(post("/api/v1/admin/market/backfill").header("X-Admin-Token", "test-admin-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"timeframe\":\"15m\",\"from\":\"2024-06-07T00:00:00Z\",\"to\":\"2024-06-03T00:00:00Z\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/admin/market/backfill").header("X-Admin-Token", "test-admin-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"timeframe\":\"2h\",\"from\":\"2024-06-03T00:00:00Z\",\"to\":\"2024-06-07T00:00:00Z\"}"))
                .andExpect(status().isBadRequest());
    }
}
