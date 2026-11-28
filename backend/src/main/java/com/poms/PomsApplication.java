package com.poms;

import com.poms.config.AppProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
@EnableConfigurationProperties(AppProperties.class)
public class PomsApplication {
    public static void main(String[] args) {
        // Allows Hibernate's bytecode library to run on JDKs newer than it officially supports.
        System.setProperty("net.bytebuddy.experimental", "true");
        SpringApplication.run(PomsApplication.class, args);
    }
}
