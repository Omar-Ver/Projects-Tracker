package com.poms.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.http.HttpHeaders;
import org.springframework.web.filter.ShallowEtagHeaderFilter;

import java.io.IOException;

/**
 * Company settings (with the logo, ~200 KB) are loaded on every page load but rarely change.
 * The response gets an ETag and may be kept by the browser, which asks again each time
 * ("no-cache") and gets an empty "304 Not Modified" while nothing has changed.
 * "private" keeps shared proxies from storing it.
 */
@Configuration
public class SettingsCacheFilter {

    @Bean
    public FilterRegistrationBean<ShallowEtagHeaderFilter> settingsEtagFilter() {
        ShallowEtagHeaderFilter filter = new ShallowEtagHeaderFilter() {
            @Override
            protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
                    throws ServletException, IOException {
                if ("GET".equals(req.getMethod())) res.setHeader(HttpHeaders.CACHE_CONTROL, "private, no-cache");
                super.doFilterInternal(req, res, chain);
            }
        };
        FilterRegistrationBean<ShallowEtagHeaderFilter> reg = new FilterRegistrationBean<>(filter);
        reg.addUrlPatterns("/api/settings", "/api/settings/public");
        reg.setOrder(Ordered.HIGHEST_PRECEDENCE + 10);
        return reg;
    }
}
