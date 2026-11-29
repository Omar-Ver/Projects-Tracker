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
        // One-off data move from the built-in H2 file to PostgreSQL: java -jar app.jar transfer-from-h2 --from=data/poms
        if (args.length > 0 && com.poms.tools.H2ToPostgresTransfer.COMMAND.equals(args[0])) {
            System.exit(com.poms.tools.H2ToPostgresTransfer.run(java.util.Arrays.copyOfRange(args, 1, args.length)));
        }
        SpringApplication.run(PomsApplication.class, args);
    }
}
