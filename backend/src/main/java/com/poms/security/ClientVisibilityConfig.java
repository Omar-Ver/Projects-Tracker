package com.poms.security;

import com.poms.common.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.aopalliance.intercept.MethodInterceptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.repository.core.support.RepositoryFactoryBeanSupport;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.HandlerMapping;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Applies {@link ClientVisibility} to every repository, and to every address that names a record. */
@Configuration
public class ClientVisibilityConfig implements WebMvcConfigurer {

    /** Lookups by something that must be unique: the caller has to know it is taken, and must not say by whom when it is hidden. */
    private static final Set<String> UNIQUE = Set.of("findByEmployeeIdIgnoreCase", "findByEmailNormalized", "findByWorkEmailNormalized",
            "findByPhoneNormalized", "findByNameNormalized", "findByPoNumberIgnoreCase");
    private static final Pattern RECORD = Pattern.compile("^/api/(clients|projects|purchase-orders|po-lines|employees|vacancies|invoices)/\\{(\\w+)}(/.*)?$");

    private final ObjectProvider<ClientVisibility> visibility;

    public ClientVisibilityConfig(ObjectProvider<ClientVisibility> visibility) { this.visibility = visibility; }

    @Bean
    static BeanPostProcessor clientVisibilityOnRepositories(ObjectProvider<ClientVisibility> visibility) {
        MethodInterceptor filter = call -> {
            String name = call.getMethod().getName();
            // a whole table is read once per read-only transaction; what the user may see is taken out below, for each caller
            Object result = name.startsWith("find") && call.getArguments().length == 0
                    ? com.poms.repository.ReadOnce.list(List.of(call.getThis(), name), call::proceed) : call.proceed();
            return name.startsWith("find") && !UNIQUE.contains(name) ? visible(result, visibility) : result;
        };
        return new BeanPostProcessor() {
            @Override
            public Object postProcessBeforeInitialization(Object bean, String beanName) {
                if (bean instanceof RepositoryFactoryBeanSupport<?, ?, ?> f)
                    f.addRepositoryFactoryCustomizer(factory -> factory.addRepositoryProxyPostProcessor((proxy, info) -> proxy.addAdvice(0, filter)));
                return bean;
            }
        };
    }

    private static Object visible(Object result, ObjectProvider<ClientVisibility> visibility) {
        if (result instanceof Optional<?> o)
            return o.isPresent() && ClientVisibility.guarded(o.get()) && !visibility.getObject().sees(o.get()) ? Optional.empty() : result;
        if (result instanceof List<?> l) {
            if (l.isEmpty() || !ClientVisibility.guarded(l.get(0))) return result;
            ClientVisibility v = visibility.getObject();
            if (l.stream().allMatch(v::sees)) return result;
            List<Object> out = new ArrayList<>(l.size());
            for (Object x : l) if (v.sees(x)) out.add(x);
            return out;
        }
        return result;
    }

    /** /api/employees/12/... of a hidden person is "not found", whatever is read there and however. */
    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
                // the matched route and its decoded values, so no spelling of the address gets round it
                Matcher m = RECORD.matcher(String.valueOf(request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE)));
                if (!m.matches() || !(request.getAttribute(HandlerMapping.URI_TEMPLATE_VARIABLES_ATTRIBUTE) instanceof Map<?, ?> vars)) return true;
                String id = String.valueOf(vars.get(m.group(2)));
                if (id.matches("\\d{1,18}") && !visibility.getObject().seesPath(m.group(1), Long.valueOf(id))) throw ApiException.notFound("Not found.");
                return true;
            }
        }).addPathPatterns("/api/**");
    }
}
