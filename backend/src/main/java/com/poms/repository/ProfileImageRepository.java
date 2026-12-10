package com.poms.repository;

import com.poms.domain.ProfileImage;
import com.poms.domain.ProfileImage.Kind;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface ProfileImageRepository extends JpaRepository<ProfileImage, Long> {

    /** One user's pictures without their bytes (the page loads each picture by its own address). */
    interface Summary {
        Long getId();
        Kind getKind();
        int getWidth();
        int getHeight();
        boolean isCutOut();
        int getPosition();
    }

    @Query("select p.id as id, p.kind as kind, p.width as width, p.height as height, p.cutOut as cutOut, p.position as position "
            + "from ProfileImage p where p.userId = :userId order by p.kind, p.position, p.id")
    List<Summary> summaries(Long userId);

    List<ProfileImage> findByUserIdAndKindOrderByPositionAscIdAsc(Long userId, Kind kind);

    long countByUserIdAndKind(Long userId, Kind kind);

    Optional<ProfileImage> findByIdAndUserId(Long id, Long userId);

    /** Ids only: asked on every page load (the top bar's picture), so never the bytes. */
    @Query("select p.id from ProfileImage p where p.userId = :userId and p.kind = :kind order by p.position, p.id")
    List<Long> idsOf(Long userId, Kind kind);
}
