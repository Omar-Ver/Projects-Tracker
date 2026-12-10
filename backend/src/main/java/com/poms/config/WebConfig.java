package com.poms.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.resource.PathResourceResolver;

import org.springframework.http.CacheControl;

import java.io.IOException;
import java.util.concurrent.TimeUnit;

@Configuration
public class WebConfig implements WebMvcConfigurer {

    private final AppProperties props;
    private final LifecycleInterceptor lifecycleInterceptor;

    public WebConfig(AppProperties props, LifecycleInterceptor lifecycleInterceptor) {
        this.props = props; this.lifecycleInterceptor = lifecycleInterceptor;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(lifecycleInterceptor).addPathPatterns("/api/**");
    }

    /** CORS for the Vite dev server (npm run dev on :5173). */
    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                .allowedOrigins(props.corsOrigins().toArray(String[]::new))
                .allowedMethods("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS")
                .exposedHeaders("Content-Disposition");
    }

    /**
     * Serves the built React app from classpath:/static and falls back to index.html
     * for client-side routes (e.g. /employees/12), so deep links work after a refresh.
     */
    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        // Built app code and styles: their file names change on every build (index-<hash>.js),
        // so browsers may keep them for a year. index.html is never cached, so updates show at once.
        registry.addResourceHandler("/assets/**")
                .addResourceLocations("classpath:/static/assets/")
                .setCacheControl(CacheControl.maxAge(365, TimeUnit.DAYS).cachePublic().immutable());
        // the sticker cut-out model: its file name carries its version, so browsers may keep it (it is large)
        registry.addResourceHandler("/cutout/**")
                .addResourceLocations("classpath:/static/cutout/")
                .setCacheControl(CacheControl.maxAge(365, TimeUnit.DAYS).cachePublic().immutable());
        // icons rarely change: a day is enough
        registry.addResourceHandler("/favicon.ico", "/favicon-*.png", "/apple-touch-icon.png")
                .addResourceLocations("classpath:/static/")
                .setCacheControl(CacheControl.maxAge(1, TimeUnit.DAYS).cachePublic());
        registry.addResourceHandler("/**")
                .addResourceLocations("classpath:/static/")
                .resourceChain(true)
                .addResolver(new PathResourceResolver() {
                    @Override
                    protected Resource getResource(String resourcePath, Resource location) throws IOException {
                        Resource requested = location.createRelative(resourcePath);
                        if (requested.exists() && requested.isReadable()) return requested;
                        // a missing API address or model file is a 404, never the app's page
                        if (resourcePath.startsWith("api/") || resourcePath.startsWith("cutout/")) return null;
                        Resource index = new ClassPathResource("/static/index.html");
                        return index.exists() ? index : null;
                    }
                });
    }
}
