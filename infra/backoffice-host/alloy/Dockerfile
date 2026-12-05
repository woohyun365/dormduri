# 백오피스 관측 설정 image `dormduri/backoffice-observability-config`(backoffice-foundation D-BF15). Alloy 설정과 Alloy image 판
# 조각만 담는 FROM scratch image이고 실행하지 않는다. 백오피스 배포 document가 `docker create` 뒤 `docker cp`로
# /dormduri-observability를 host의 /opt/dormduri/observability/config/<digest>/에 펼치고, Alloy container가 그 alloy/ 경로를 읽기
# 전용으로 mount한다. document의 관측 단계는 판 조각(compose.images.yml)을 백오피스 compose 뒤에 넘겨 Alloy image를 정한다(배포
# document에는 외부 image 판이 없다). build context는 이 디렉터리다(backoffice-cd). secret(수신 주소·token)은 담지 않는다.
FROM scratch
COPY compose.images.yml /dormduri-observability/
COPY config.alloy /dormduri-observability/alloy/
